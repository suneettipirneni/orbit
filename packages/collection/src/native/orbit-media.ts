// A note can arrive before its images. Give files their own background
// worker and their own saved position in the server log. The scanner
// discovers files changed outside Orbit. Jobs record the exact bytes a
// note edit saved. Both can produce uploads, so their outstanding work
// must be reflected in status even before the next network request.
//
//   saved image jobs ---+
//   directory changes --+--> media journal --> relay
//   requested card -----+--> prioritize its missing files

import type { Commands } from "@orbit/contracts";
import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { watch, type FSWatcher } from "node:fs";
import type { mediaJobs } from "./orbit-media-jobs.ts";
import { openMediaJournal } from "@orbit/anki-core";
import {
  createRelayAdapter,
  InvalidSyncPacket,
  type OutboxPage,
  type Packet,
} from "@orbit/sync-client";

interface MediaState {
  cursor: number;
  pending: number;
  conflicts: number;
  receiving: number;
  seedRemaining?: number;
}

// Directory events only shorten the idle poll. Native reconciliation on open
// and after a timeout covers missed events, sleep, imports and external edits.
export function openOrbitMedia(
  directory: string,
  config: { url: string; token: string; key: string; seedKey?: string },
  jobs?: ReturnType<typeof mediaJobs>,
) {
  const rpc = openMediaJournal(directory, config.key);
  async function status() {
    const state = await rpc<MediaState>("status");
    if (jobs) state.pending += await jobs.count();
    return state;
  }
  const pending = () => rpc<OutboxPage>("pending");
  let review: string[] = [];
  // Only one step owns the journal at a time. Plan once before entering
  // the relay so a finished local install can wake the UI even offline.
  let planned: OutboxPage | undefined;
  async function apply(cursor: number, packet: Packet) {
    // The native journal knows whether the encrypted bytes were valid.
    // Preserve ordinary filesystem errors so they can retry after backoff.
    const result = await rpc<{ changed: string[] } | { invalidPacket: true }>("apply", {
      cursor,
      packet,
    });
    if ("invalidPacket" in result) throw new InvalidSyncPacket("media");
    return result;
  }
  let active: ReturnType<typeof run> | undefined;
  let request: AbortController | undefined;
  let idle = false,
    closed = false;
  const relay = createRelayAdapter({
    channel: "media",
    url: config.url,
    token: config.token,
    store: {
      pending() {
        if (!planned) throw Error("Missing attachment plan.");
        return planned;
      },
      status,
      // Keep binary payloads off the JSON bridge. Only the media actor
      // writes this private scratch file and the journal verifies its bytes.
      async seedChunk(id, bytes) {
        if (!config.seedKey) throw Error("Restore this device's initial media key.");
        const file = join(dirname(directory), "orbit-media", "seed.chunk");
        // Never truncate a leftover path. A restored profile can have
        // two names for the same file, including a saved attachment.
        const temp = file + "." + randomUUID();
        try {
          await writeFile(temp, bytes, { flag: "wx", mode: 0o600 });
          await rename(temp, file);
        } catch (error) {
          await rm(temp, { force: true });
          throw error;
        }
        return rpc<{ changed: string[] }>("seedChunk", { id, secret: config.seedKey });
      },
      seedFailed: (id) => rpc<void>("seedFailed", { id }),
      preview: (head, entries, checkpoint) =>
        rpc<{ changed: string[] }>("preview", { head, entries, review, checkpoint }),
      apply: (cursor, packet) => {
        idle = false;
        return apply(cursor, packet);
      },
    },
  });
  function wake() {
    if (idle) request?.abort();
  }
  let watcher: FSWatcher | undefined;
  try {
    watcher = watch(directory, { persistent: false }, wake);
    watcher.on("error", () => watcher?.close());
  } catch {
    // Sandboxed filesystems may not support watches. Keep polling.
  }
  async function run(wait: boolean) {
    request = new AbortController();
    idle = wait;
    try {
      const deferScan = (await jobs?.stage(rpc, review)) ?? false;
      const page = await rpc<OutboxPage | { installed: string[] }>("plan", { review, deferScan });
      if ("installed" in page) {
        // This step never reached the relay. Keep lastSync unchanged.
        return {
          ...(await status()),
          changed: true,
          keys: ["media", ...page.installed],
          more: true,
          interrupted: true,
        };
      }
      planned = page;
      if (page.packets.length || page.seed) idle = false;
      return await relay.step(wait && !deferScan, request.signal);
    } catch (error) {
      if (!request.signal.aborted || closed) throw error;
      return { ...(await status()), changed: false, more: true, interrupted: true };
    } finally {
      planned = undefined;
      idle = false;
      request = undefined;
    }
  }
  return {
    prioritize(texts: string[]) {
      if (review.length === texts.length && review.every((text, i) => text === texts[i])) return;
      review = texts;
      wake();
    },
    conflicts(before: number | null, name?: string) {
      return rpc<Commands["orbitMediaConflictPage"]["output"]>("conflictPage", { before, name });
    },
    status,
    pending,
    apply,
    wake,
    interrupt() {
      request?.abort();
    },
    step(wait: boolean) {
      if (closed) throw Error("Media replica closed.");
      return (active ??= run(wait).finally(() => {
        active = undefined;
      }));
    },
    close() {
      closed = true;
      watcher?.close();
      request?.abort();
    },
  };
}
