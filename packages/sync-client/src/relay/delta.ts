// A delta is the set of changes since our last saved position. It can
// span several responses (pages). Check that each page starts exactly
// where the last local commit stopped and contains no missing positions.
//
// Treat the response as untrusted until the full page is structurally
// valid. An echo saves bandwidth by omitting bytes the sender already
// has, so it must resolve within this request, even if the outbox has
// changed since the POST. Never look up an echo in the current queue.
//
//   response    [41, 42, 44]  -> gap at 43 -> hand nothing to the owner
//   valid page  [41, 42, 43]  -> apply 41,42 -> fail 43 -> resume after 42
//
// Only the local owner can authenticate ciphertext and commit a cursor.
// The second case must still notify readers of the committed prefix.

import type { Packet, LogEntry, ReceivedPacket, RelayStore } from "./types.ts";
import { readCheckpoints } from "./checkpoints.ts";
import { supportsBase64, unpack } from "./packet-encoding.ts";

// A server without delta support ignores the request header. Keep its
// 64-entry bound until an actual response confirms the larger window.
export const standardWindow = 64;
export const deltaWindow = 256;

function isVerdict(value: unknown): value is NonNullable<ReceivedPacket["verdict"]> {
  return (
    value === "accepted" ||
    value === "rebased" ||
    value === "conflict" ||
    value === "staged" ||
    value === "legacy"
  );
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Expand only references to this request's sealed bytes. Validate the
// complete sequence before giving the first entry to the local owner.
export function decodePage(
  page: unknown,
  cursor: number,
  packets: Packet[],
  collection: boolean,
  checkpoint?: string,
) {
  if (!record(page)) throw Error("Invalid sync page.");
  const { head, changes: rows, delta, encoding } = page;
  const encoded = encoding === "base64" && supportsBase64;
  const compact = collection && delta === 1;
  if (
    (encoding !== undefined && !encoded) ||
    (delta !== undefined && !compact) ||
    typeof head !== "number" ||
    !Number.isSafeInteger(head) ||
    head < cursor ||
    !Array.isArray(rows) ||
    rows.length > (compact ? deltaWindow : standardWindow) ||
    (!rows.length && head > cursor)
  )
    throw Error("Invalid sync page.");

  const submitted = new Map(packets.map(({ id, body }) => [id, body]));
  const seen = new Set<string>();
  const changes: LogEntry[] = [];
  for (const entry of rows as unknown[]) {
    if (
      !record(entry) ||
      entry.cursor !== ++cursor ||
      entry.cursor > head ||
      typeof entry.id !== "string" ||
      !/^[a-f0-9]{24}$/.test(entry.id) ||
      seen.has(entry.id)
    ) {
      throw Error("Missing or corrupt sync operation.");
    }
    seen.add(entry.id);
    let body = entry.body;
    if (entry.echo !== undefined) {
      if (!compact || entry.echo !== true || entry.body !== undefined || !submitted.has(entry.id))
        throw Error("Invalid sync echo.");
      body = submitted.get(entry.id);
    } else if (encoded) body = unpack(body);
    if (
      typeof body !== "string" ||
      body.length > 8 * 1024 * 1024 ||
      body.length < 32 ||
      body.length % 2 ||
      !/^[0-9a-f]+$/.test(body)
    )
      throw Error("Missing or corrupt sync operation.");
    const row: LogEntry = { id: entry.id, body, cursor };
    if (collection) {
      if (!isVerdict(entry.verdict)) throw Error("Missing or corrupt sync operation.");
      row.verdict = entry.verdict;
    }
    changes.push(row);
  }
  const checkpoints = readCheckpoints(page.checkpoints, checkpoint, cursor, head, !changes.length);
  return { head, changes, compact, encoded, preview: page.preview, checkpoints };
}

// A store throws this only when the incoming collection or attachment operation failed
// verification before commit. A timeout or a full disk must not be
// mistaken for evidence of unreadable data. Never attach packet contents.
export class InvalidSyncPacket extends Error {
  constructor(channel: "collection" | "media" = "collection") {
    super(
      channel === "media"
        ? "Media authentication or header verification failed."
        : "Unable to verify the next encrypted change.",
    );
  }
}

// The network page can be much larger than a safe collection transaction.
// A host may apply a shorter prefix to yield to local review commands.
export async function applyDeltas(
  store: RelayStore,
  changes: LogEntry[],
  collection: boolean,
  signal: AbortSignal,
) {
  const keys = new Set<string>();
  let index = 0;
  while (index < changes.length) {
    const { cursor, id, body, verdict } = changes[index];
    try {
      if (signal.aborted) throw signal.reason;
      if (collection && store.applyGroup) {
        let end = index;
        while (end < changes.length && end - index < 16 && changes[end].body.length <= 4096) end++;
        if (end > index + 1) {
          const group = changes
            .slice(index, end)
            .map(({ cursor, id, body, verdict }) => ({ cursor, id, body, verdict }));
          const result = await store.applyGroup(group);
          if (
            !Number.isInteger(result.applied) ||
            result.applied < 0 ||
            result.applied > group.length
          )
            throw Error("Invalid applied prefix.");
          if (result.applied > 0) {
            for (const key of result.changed) keys.add(key);
            index += result.applied;
            continue;
          }
          // The owner can yield to a pause while checking the group.
          // Zero saved entries means the individual retry is a new write.
          // Recheck before starting it, keeping any earlier commits above.
          if (signal.aborted) throw signal.reason;
        }
      }
      const result = await store.apply(cursor, collection ? { id, body, verdict } : { id, body });
      for (const key of result.changed) keys.add(key);
      index++;
    } catch (error) {
      // Keep every earlier invalidation. A valid rename at 41 should
      // appear even when an unreadable grade at 42 stops this page.
      // Both logs are ordered. If a picture was installed at 41, keep
      // its filename in keys so a visible card can refresh even though
      // the recording at 42 needs repair. Never skip ahead to 43.
      if (error instanceof InvalidSyncPacket)
        return { keys, invalidPacket: cursor, complete: false };
      // Return only the durable prefix. The next page starts at the failed
      // entry and surfaces the error if it still cannot be applied.
      if (index === 0) throw error;
      break;
    }
  }
  return { keys, invalidPacket: undefined, complete: index === changes.length };
}
