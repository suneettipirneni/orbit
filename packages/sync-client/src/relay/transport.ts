// Protocol, response shape and encoding answer different questions.
// Protocol gates which collection operations both peers can interpret.
// Delta allows a reply to refer to bytes already in this request. Base64
// only changes the representation of those bytes on the wire.
//
//   durable hex -> optional Base64 -> POST -> validate JSON -> hex
//                                           \-> inline seed bytes
//
// A successful HTTP response can contain a rejected edit. Preserve the
// server verdict through decoding so local replay can archive the edit.
// A 412 means the relay no longer has the history we saved. Keep this
// distinct from a rejected edit. There is no decision to replay, and we
// must preserve the entire queue until the operator restores the log.

import type { OutboxPage, RelayOptions } from "./types.ts";
import type { Transfer } from "./read-ahead.ts";
import { binaryCodec } from "./binary-codec.ts";
import { pack, unpackPreview } from "./packet-encoding.ts";
import { checkpointFields } from "./checkpoints.ts";
import { decodePage } from "./delta.ts";

import { checkExchange } from "./response.ts";

const protocol = 6;

// Only this boundary serializes packets for the network. It has no
// authority to advance a checkpoint or delete a local outbox entry.
export function createTransport({
  url,
  token,
  store,
  channel = "collection",
  codec = binaryCodec,
  authenticatedFetch,
  fetch: customFetch,
}: RelayOptions) {
  const send = authenticatedFetch ?? customFetch ?? globalThis.fetch;
  const endpoint = new URL(url);
  if (
    (!authenticatedFetch && !/^[0-9a-f]{64}$/.test(token ?? "")) ||
    (endpoint.protocol !== "https:" &&
      !(endpoint.protocol === "http:" && endpoint.hostname === "127.0.0.1")) ||
    endpoint.username ||
    endpoint.password ||
    !/^(?:\/c\/[0-9a-f]{64})?\/v1\/changes$/.test(endpoint.pathname) ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error("Invalid sync endpoint or token.");
  if (channel === "media") endpoint.pathname = new URL("media", endpoint).pathname;

  const collection = channel === "collection";
  // A buffered request cannot change the negotiated encoding, upload
  // window or checkpoint. Publish those only when exchange consumes it.
  async function requestPage(
    page: OutboxPage,
    signal: AbortSignal,
    wait: boolean,
    encodedUpload: boolean,
    receipt?: OutboxPage["receipt"],
  ): Promise<Transfer> {
    // Whitelist the wire fields. Host stores can attach local metadata
    // to an outbox record that must never be sent to the relay.
    const packets = page.packets.map(({ id, body }) => ({ id, body }));
    // These optional headers are opaque routing hints. Keep filenames,
    // review HTML and all other local metadata off the wire.
    const headers: Record<string, string> = codec ? { "Orbit-Accept-Packets": "base64" } : {};
    if (!collection && store.preview) {
      if (page.index && /^[0-9a-f]+$/.test(page.index) && page.index.length === packets.length * 57)
        headers["Orbit-Media-Index"] = page.index;
      if (page.want && /^(?:[0-9a-f]{32}){1,8}$/.test(page.want))
        headers["Orbit-Media-Want"] = page.want;
    }
    // Offer a seed read only on an empty media pull. A newer log
    // position always takes priority over the initial file.
    const seed = !collection && !packets.length && store.seedChunk && page.seed;
    if (seed && /^[a-f0-9]{64}$/.test(seed)) headers["Orbit-Seed"] = seed;
    // Use a JSON field so older strict relays reject this request before
    // writing. A header could be silently ignored by an older server.
    const fields = checkpointFields(page, receipt);
    const { checkpoint } = fields;
    const response = await send(endpoint.href, {
      method: "POST",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: {
        ...headers,
        ...(collection ? { "Orbit-Delta": "1" } : {}),
        ...(token && { Authorization: "Bearer " + token }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        protocol: collection ? protocol : undefined,
        cursor: page.cursor,
        ...fields,
        encoding: encodedUpload ? "base64" : undefined,
        packets: encodedUpload ? packets.map((packet) => pack(packet, codec)) : packets,
        wait: wait && !packets.length && !seed,
      }),
    });
    checkExchange(response, checkpoint !== undefined, collection ? protocol : undefined);
    if (seed && response.headers.get("Orbit-Seed") === seed)
      return {
        page,
        head: page.cursor,
        changes: [],
        inline: response,
        compact: false,
        encoded: false,
      };
    const responsePage: unknown = await response.json();
    const {
      head,
      changes,
      compact,
      encoded,
      checkpoints,
      preview: rows,
    } = decodePage(responsePage, page.cursor, packets, collection, checkpoint, codec);
    const preview = headers["Orbit-Media-Want"] ? unpackPreview(rows, encoded, codec) : undefined;
    return {
      page,
      head,
      changes,
      compact,
      encoded,
      ...(checkpoints ? { checkpoints } : {}),
      ...(preview ? { preview } : {}),
    };
  }

  return { endpoint, requestPage };
}
