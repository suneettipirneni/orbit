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

import type { ConflictDecision, ConflictPage, ConflictReceipt } from "@orbit/sync-client";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CoreCollection } from "@orbit/anki-core";
import { setImmediate as yieldToOwner } from "node:timers/promises";

import {
  createRelayAdapter,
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
  { observeLocal = false } = {},
) {
  const { key, token, url } = config;
  if (!/^[0-9a-f]{64}$/.test(key) || key === token) throw Error("Invalid Orbit Sync key.");
  const rpc = <T>(action: string, input: object = {}) =>
    core.invoke<T>("OrbitSync", { action, ...input });
  rpc("enable", { key, observeLocal });
  migrateStudySets(core);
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
) {
  const file = join(dirname(core.databasePath), "orbit-sync.json");
  const enrolled = !!core.query("SELECT 1 FROM sqlite_master WHERE name='orbit_stream'").length;
  if (!existsSync(file)) {
    if (enrolled) throw Error("Restore this replica’s orbit-sync.json before opening.");
    return;
  }
  if (!enrolled) throw Error("Pair with a seeded Orbit replica before syncing.");
  let closed = false,
    offline = false,
    accessDenied = false,
    historyMismatch = false,
    lastSync = 0;
  let invalidPacket: number | undefined;
  let updateRequired: "app" | "server" | undefined;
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
    { observeLocal: true },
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
      accessDenied = page.accessDenied === true;
      updateRequired = page.updateRequired;
      historyMismatch = page.historyMismatch === true;
      invalidPacket = page.invalidPacket;
      offline = accessDenied || !!updateRequired || historyMismatch || !!invalidPacket;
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
    inspect: client.inspect,
    resolve(input: ConflictDecision) {
      const receipt = client.resolve(input);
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
      ...(accessDenied ? { accessDenied } : {}),
      ...(updateRequired ? { updateRequired } : {}),
      ...(historyMismatch ? { historyMismatch } : {}),
      ...(invalidPacket ? { invalidPacket } : {}),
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
