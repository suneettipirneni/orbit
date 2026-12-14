import { supportsBase64, unpack } from "./packet-encoding.js";

// A server without delta support ignores the request header. Keep its
// 64-entry bound until an actual response confirms the larger window.
export const standardWindow = 64;
export const deltaWindow = 256;

const verdicts = new Set(["accepted", "rebased", "conflict", "staged", "legacy"]);

// Expand only references to this request's sealed bytes. Validate the
// complete sequence before giving the first entry to the local owner.
export function decodePage({ head, changes, delta, encoding }, cursor, packets, collection) {
  const encoded = encoding === "base64" && supportsBase64;
  const compact = collection && delta === 1;
  if (
    (encoding !== undefined && !encoded) ||
    (delta !== undefined && !compact) ||
    !Number.isSafeInteger(head) ||
    head < cursor ||
    !Array.isArray(changes) ||
    changes.length > (compact ? deltaWindow : standardWindow) ||
    (!changes.length && head > cursor)
  )
    throw Error("Invalid sync page.");

  const submitted = new Map(packets.map(({ id, body }) => [id, body]));
  const seen = new Set();
  for (const entry of changes) {
    if (
      !entry ||
      (collection && !verdicts.has(entry.verdict)) ||
      entry.cursor !== ++cursor ||
      entry.cursor > head ||
      typeof entry.id !== "string" ||
      !/^[a-f0-9]{24}$/.test(entry.id) ||
      seen.has(entry.id)
    ) {
      throw Error("Missing or corrupt sync operation.");
    }
    seen.add(entry.id);
    if (entry.echo !== undefined) {
      if (!compact || entry.echo !== true || entry.body !== undefined || !submitted.has(entry.id))
        throw Error("Invalid sync echo.");
      entry.body = submitted.get(entry.id);
      delete entry.echo;
    } else if (encoded) entry.body = unpack(entry.body);
    if (
      typeof entry.body !== "string" ||
      entry.body.length > 8 * 1024 * 1024 ||
      entry.body.length < 32 ||
      entry.body.length % 2 ||
      !/^[0-9a-f]+$/.test(entry.body)
    )
      throw Error("Missing or corrupt sync operation.");
  }
  return { head, changes, compact, encoded };
}

// The network page can be much larger than a safe collection transaction.
// A host may apply a shorter prefix to yield to local review commands.
export async function applyDeltas(store, changes, collection, signal) {
  const keys = new Set();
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
        }
      }
      const result = await store.apply(cursor, collection ? { id, body, verdict } : { id, body });
      for (const key of result.changed) keys.add(key);
      index++;
    } catch (error) {
      // Return only the durable prefix. The next page starts at the failed
      // entry and surfaces the error if it still cannot be applied.
      if (index === 0) throw error;
      break;
    }
  }
  return keys;
}
