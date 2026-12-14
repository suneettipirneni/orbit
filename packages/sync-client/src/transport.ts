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
// A 401 or 426 has no replayable page. The session decides when to retry.

import type { OutboxPage, RelayOptions } from "./relay-types.ts";
import type { Transfer } from "./read-ahead.ts";
import { pack, supportsBase64, unpackPreview } from "./packet-encoding.ts";
import { decodePage } from "./delta.ts";

const protocol = 3;
export class AccessDenied extends Error {}
export class UpdateRequired extends Error {
  readonly target: "app" | "server";
  constructor(response: Response) {
    super("Incompatible Orbit Sync protocol.");
    // Protocol 2 servers return 426 without a version header.
    this.target = Number(response.headers.get("Orbit-Protocol")) > protocol ? "app" : "server";
  }
}

// Only this boundary serializes packets for the network. It has no
// authority to advance a checkpoint or delete a local outbox entry.
export function createTransport({
  url,
  token,
  store,
  channel = "collection",
  fetch: send = globalThis.fetch,
}: RelayOptions) {
  const endpoint = new URL(url);
  if (
    !/^[0-9a-f]{64}$/.test(token) ||
    (endpoint.protocol !== "https:" &&
      !(endpoint.protocol === "http:" && endpoint.hostname === "127.0.0.1")) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.pathname !== "/v1/changes" ||
    endpoint.search ||
    endpoint.hash
  )
    throw Error("Invalid Orbit Sync endpoint or token.");
  if (channel === "media") endpoint.pathname = "/v1/media";

  const collection = channel === "collection";
  // A buffered request cannot change the negotiated encoding, upload
  // window or checkpoint. Publish those only when exchange consumes it.
  async function requestPage(
    page: OutboxPage,
    signal: AbortSignal,
    wait: boolean,
    encodedUpload: boolean,
  ): Promise<Transfer> {
    // Whitelist the wire fields. Host stores can attach local metadata
    // to an outbox record that must never be sent to the relay.
    const packets = page.packets.map(({ id, body }) => ({ id, body }));
    // These optional headers are opaque routing hints. Keep filenames,
    // review HTML and all other local metadata off the wire.
    const headers: Record<string, string> = supportsBase64
      ? { "Orbit-Accept-Packets": "base64" }
      : {};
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
    const response = await send(endpoint.href, {
      method: "POST",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: {
        ...headers,
        ...(collection ? { "Orbit-Delta": "1" } : {}),
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        protocol: collection ? protocol : undefined,
        cursor: page.cursor,
        encoding: encodedUpload ? "base64" : undefined,
        packets: encodedUpload ? packets.map(pack) : packets,
        wait: wait && !packets.length && !seed,
      }),
    });
    if (collection && response.status === 426) throw new UpdateRequired(response);
    if (response.status === 401) throw new AccessDenied("Sync relay returned 401");
    if (!response.ok) throw Error("Sync relay returned " + response.status);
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
      preview: rows,
    } = decodePage(responsePage, page.cursor, packets, collection);
    const preview = headers["Orbit-Media-Want"] ? unpackPreview(rows, encoded) : undefined;
    return { page, head, changes, compact, encoded, ...(preview ? { preview } : {}) };
  }

  return { endpoint, requestPage };
}
