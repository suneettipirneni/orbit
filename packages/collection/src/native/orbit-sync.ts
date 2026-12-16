import type { ConflictPage } from "@orbit/contracts/study-conflicts";
// The collection owner is the one process allowed to operate this open
// database. The web and desktop views ask it for work. A grade must not
// spend a network round trip waiting for that process to become available.
//
//   owner queue   [read outbox] [answer card] [apply 41] [grade] [apply 42]
//   network                    [send and receive]
//
// A page is a batch for transport, not one giant database transaction.
// Schedule short pieces of replay alongside ordinary local commands. The
// card on screen can change between pieces, so test each committed piece
// against the card that is current at that moment.
//
// The key opens encrypted content inside the native owner. The token
// authorizes HTTP requests. Pass only the token to the relay adapter.

import type { ConflictDecision, ConflictReceipt, UploadStatus } from "@orbit/sync-client";
import { readFileSync } from "node:fs";
import { replicaLinkPath } from "./replica-files.ts";
import type { CoreCollection } from "@orbit/anki-core";
import { setImmediate as yieldToOwner } from "node:timers/promises";

import {
  createRelayAdapter,
  syncRecovery,
  type SyncRecovery,
  InvalidSyncPacket,
  type ReceivedPacket,
  type OutboxPage,
} from "@orbit/sync-client";
import { migrateStudySets } from "./study-set-storage.ts";
import { mediaJobs } from "./orbit-media-jobs.ts";
import { openOrbitMedia } from "./orbit-media.ts";
interface Config {
  key: string;
  seedKey?: string;
  token: string;
  url: string;
}
interface ApplyResult {
  changed: string[];
  queueUnchanged?: boolean;
  conflict?: boolean;
  preparing?: boolean;
  waiting?: boolean;
}
interface GroupResult extends ApplyResult {
  applied: number;
}
interface Status {
  cursor: number;
  pending: number;
  conflicts: number;
}

export function replica(
  core: CoreCollection,
  config: Config,
  schedule?: <T extends ApplyResult>(work: () => T) => Promise<T>,
  { observeLocal = false, prepareSets = migrateStudySets } = {},
) {
  const { key, token, url } = config;
  if (!/^[0-9a-f]{64}$/.test(key) || key === token) throw Error("Invalid Orbit Sync key.");
  const rpc = <T>(action: string, input: object = {}) =>
    core.invoke<T>("OrbitSync", { action, ...input });
  rpc("enable", { key, observeLocal });
  prepareSets(core);
  // Initial views and the first upload already include startup imports.
  // Do not attribute those changes to the first unrelated worker request.
  if (observeLocal) rpc("takeLocalChanges");
  const pending = (limit = 64) => rpc<OutboxPage>("pending", { limit });
  const pendingAfter = (after: string, limit: number) =>
    rpc<OutboxPage>("pending", { after, limit });
  const status = () => rpc<Status>("status");
  function apply(cursor: number, { id, body, verdict }: ReceivedPacket) {
    return rpc<{ changed: string[]; conflict?: boolean }>("apply", {
      cursor,
      packet: { id, body },
      verdict,
    });
  }
  // Return the owner queue to local commands between preparation slices.
  // While the decoder works independently, sleep instead of busy polling.
  async function applyCooperatively(cursor: number, { id, body, verdict }: ReceivedPacket) {
    // Turn the native failure variant into a typed error before the
    // scheduler can treat it as a receipt. Checking error text would
    // confuse local SQLite failures with authentication failures.
    function applySlice(action: "beginApply" | "continueApply", input: object) {
      const result = rpc<ApplyResult | { invalidPacket: true }>(action, input);
      if ("invalidPacket" in result) throw new InvalidSyncPacket();
      return result;
    }
    let work = () => applySlice("beginApply", { cursor, packet: { id, body }, verdict });
    for (;;) {
      const result = schedule ? await schedule(work) : work();
      if (!result.preparing) {
        // Direct consumers have no owner scheduler. Let timers and local
        // commands run even when every operation fits in one native call.
        if (!schedule) await yieldToOwner();
        return result;
      }
      if (result.waiting) await new Promise((resolve) => setTimeout(resolve, 2));
      else if (!schedule) await yieldToOwner();
      work = () => applySlice("continueApply", { cursor, id });
    }
  }
  async function applyGroup(entries: (ReceivedPacket & { cursor: number })[]) {
    const work = () => rpc<GroupResult>("applyGroup", { entries });
    if (schedule) return schedule(work);
    const result = work();
    await yieldToOwner();
    return result;
  }
  const adapter = createRelayAdapter({
    url,
    token,
    uploadAhead: true,
    store: {
      pending,
      pendingAfter,
      status,
      apply: applyCooperatively,
      applyGroup,
    },
  });
  function inspect(before: number | null, cardId?: number) {
    return rpc<ConflictPage>("inspectConflicts", { before, cardId });
  }
  function resolve({ id, version, choice }: ConflictDecision) {
    return rpc<ConflictReceipt>("resolveConflict", { id, version, choice });
  }
  return {
    apply,
    applyCooperatively,
    applyGroup,
    ...adapter,
    pending,
    pendingAfter,
    status,
    uploadStatus: (operationId: string) => rpc<UploadStatus>("uploadStatus", { operationId }),
    inspect,
    resolve,
  };
}

// Network waits are never part of the collection's serial command queue.
// Multiple renderer requests share the active page for this profile.
export function openOrbitSync(
  core: CoreCollection,
  notify: (event: string) => void,
  enqueue: (work: () => void) => void,
  invalidateReview: (keys: string[]) => boolean,
  prepareSets: () => void,
) {
  const file = replicaLinkPath(core);
  if (!file) return;
  let closed = false,
    offline = false,
    lastSync = 0;
  let recovery: SyncRecovery | undefined;
  let active: ReturnType<typeof run> | undefined;
  let controller: AbortController | undefined;
  let waiting = false;
  function local<T>(fn: () => T) {
    return new Promise<T>((resolve, reject) =>
      enqueue(() => {
        if (closed) return reject(Error("Profile closed"));
        try {
          resolve(fn());
        } catch (error) {
          reject(error);
        }
      }),
    );
  }
  let changed = false;
  let reviewChanged = false;
  const config: Config = JSON.parse(readFileSync(file, "utf8"));
  const client = replica(
    core,
    config,
    async (work) => {
      const result = await local(() => {
        const page = work();
        // The exchange publishes its own refresh below. Drain this prefix
        // before yielding the owner, or the next (possibly read-only) RPC
        // will report these peer writes as its own local commit.
        core.invoke("OrbitSync", { action: "takeTableChanges" });
        if (page.changed.length) {
          changed = true;
          // Check every committed prefix against the turn issued at that
          // instant. A grade can interleave between prefixes of one page.
          const invalidated = invalidateReview(page.changed);
          if (invalidated || !page.queueUnchanged) reviewChanged = true;
        }
        return page;
      });
      await yieldToOwner();
      return result;
    },
    { observeLocal: true, prepareSets },
  );
  const media = openOrbitMedia(core.mediaDirectory, config, mediaJobs(core, local));
  let lastComparison = "";
  async function run(wait: boolean) {
    const request = new AbortController();
    controller = request;
    waiting = wait && client.status().pending === 0;
    changed = false;
    reviewChanged = false;
    try {
      const page = await client.step(
        waiting,
        AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
      );
      // An inspector can open after this exchange. Keep the reason for
      // pausing, then read fresh counts when that window asks for status.
      recovery = syncRecovery(page);
      offline = !!recovery;
      if (!offline) lastSync = Date.now();
      // Detached inspectors do not own a sync session. A second rejected
      // learning step advances the cursor without increasing the number
      // of branches. Wake the inspector even if no live rows changed.
      const comparison = page.conflicts ? page.cursor + "/" + page.conflicts : "";
      if (!closed && !changed && lastComparison !== comparison) notify("orbitConflictRefresh");
      lastComparison = comparison;
      return { ...page, reviewChanged };
    } catch (error) {
      if (request.signal.aborted && !closed)
        return { ...client.status(), changed, reviewChanged, more: true, interrupted: true };
      offline = true;
      throw error;
    } finally {
      waiting = false;
      if (changed && !closed) notify(reviewChanged ? "refresh" : "orbitWorkspaceRefresh");
    }
  }
  return {
    media,
    interrupt() {
      controller?.abort();
      media.interrupt();
    },
    reviewMedia(noteIds: string[]) {
      // The scheduler supplies its actual study order. Fetch fields on the
      // owner, then leave parsing, disk reads and exchange to the media worker.
      const texts = noteIds.map(
        (id) => core.query("SELECT flds FROM notes WHERE id=?", [id])[0]?.[0],
      );
      media.prioritize(texts.filter((text): text is string => typeof text === "string"));
    },
    // This runs before releasing the owner's command queue. A second tab
    // cannot grade an old template or preset while notification is in flight.
    localCommit() {
      const keys = core.invoke<string[]>("OrbitSync", { action: "takeLocalChanges" });
      if (!keys.length) return;
      if (invalidateReview(keys)) return "review";
      return keys.every((key) => key === "library" || key === "tags" || key.startsWith("notes:"))
        ? "workspace"
        : "review";
    },
    uploadStatus: client.uploadStatus,
    inspect: client.inspect,
    resolve(input: ConflictDecision) {
      const receipt = client.resolve(input);
      core.invoke("OrbitSync", { action: "takeTableChanges" });
      if (waiting) controller?.abort();
      notify("syncActivity");
      if (receipt.changed.length) {
        invalidateReview(receipt.changed);
        notify("refresh");
      } else notify("orbitConflictRefresh");
      return receipt;
    },
    status: () => ({
      ...client.status(),
      offline,
      lastSync,
      ...recovery,
    }),
    step(wait: boolean) {
      if (active) return active;
      active = run(wait).finally(() => {
        active = undefined;
      });
      return active;
    },
    wake() {
      if (waiting) controller?.abort();
      notify("syncActivity");
    },
    close() {
      closed = true;
      media.close();
      controller?.abort();
    },
  };
}
