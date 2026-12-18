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
  createBlobSync,
  type BlobPlan,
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
    return rpc<MediaState>("status", { saved: await jobs?.count() });
  }
  const pending = () => rpc<OutboxPage>("pending");
  let review: string[] = [];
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
  const blobs = createBlobSync({
    url: config.url,
    token: config.token,
    store: {
      async plan() {
        if (!jobs) return rpc<BlobPlan>("plan", { review });
        const texts = review;
        const batch = await jobs.batch(texts);
        const { ids, plan } = await rpc<{ ids: string[]; plan: string }>("planJobs", {
          review: texts,
          batch: JSON.stringify(batch),
        });
        if (ids.length) await jobs.finish(ids);
        return JSON.parse(plan) as BlobPlan;
      },
      apply,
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
    },
  });
  const { step, wake, interrupt } = blobs;
  let watcher: FSWatcher | undefined;
  try {
    watcher = watch(directory, { persistent: false }, wake);
    watcher.on("error", () => watcher?.close());
  } catch {
    // Sandboxed filesystems may not support watches. Keep polling.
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
    step,
    interrupt,
    close() {
      watcher?.close();
      blobs.close();
    },
  };
}
