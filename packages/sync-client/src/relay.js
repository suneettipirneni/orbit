import { createUploadWindow, combineUpload } from "./upload-window.js";
import { createReadAhead } from "./read-ahead.js";
import { pack, supportsBase64, unpackPreview } from "./packet-encoding.js";
import { fetchSeedObject } from "./seed.js";
import { applyDeltas, decodePage, deltaWindow, standardWindow } from "./delta.js";

const protocol = 3;
class AccessDenied extends Error {}
class UpdateRequired extends Error {
  constructor(response) {
    super("Incompatible Orbit Sync protocol.");
    // Protocol 2 servers return 426 without a version header.
    this.target = Number(response.headers.get("Orbit-Protocol")) > protocol ? "app" : "server";
  }
}

// An adapter for any host that can supply an encrypted outbox and atomic
// apply. The browser app proxies this through its private collection owner.
export function createRelayAdapter({
  url,
  token,
  store,
  channel = "collection",
  fetch: send = globalThis.fetch,
  readAhead = true,
  uploadAhead = false,
}) {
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
  let packetLimit = standardWindow;
  const uploads = createUploadWindow(store);
  let acceptedBase64 = false;
  const ahead = createReadAhead(requestPage);

  async function exchange(signal, wait = false) {
    const page = await uploads.pending(packetLimit);
    // On a failed exchange, retry at the standard bound. A relay may
    // have been replaced or rolled back while a client was offline.
    packetLimit = standardWindow;
    const encodedUpload = acceptedBase64 && page.packets.length > 0;
    acceptedBase64 = false;
    const { compact, encoded, ...result } = await transfer(page, signal, wait, encodedUpload);
    if (compact) packetLimit = deltaWindow;
    acceptedBase64 = encoded;
    return result;
  }

  function transfer(page, signal, wait, encodedUpload) {
    // First uploads replace a speculative read. Later batches can use
    // the previous receipt to upload alongside that read.
    const following = uploads.head > 0 && page.packets.length > 0;
    const read = ahead.take(following ? { cursor: page.cursor, packets: [] } : page, signal);
    if (!read) return requestPage(page, signal, wait, encodedUpload);
    if (!following) return read;
    const next = { cursor: uploads.head, packets: page.packets };
    return combineUpload(read, requestPage(next, signal, false, encodedUpload), page);
  }

  // A buffered request cannot change the negotiated encoding, upload
  // window or checkpoint. Publish those only when exchange consumes it.
  async function requestPage(page, signal, wait, encodedUpload) {
    // Whitelist the wire fields. Host stores can attach local metadata
    // to an outbox record that must never be sent to the relay.
    const packets = page.packets.map(({ id, body }) => ({ id, body }));
    // These optional headers are opaque routing hints. Keep filenames,
    // review HTML and all other local metadata off the wire.
    const headers = supportsBase64 ? { "Orbit-Accept-Packets": "base64" } : {};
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
        wait: wait && !packets.length && !uploads.head && !seed,
      }),
    });
    if (collection && response.status === 426) throw new UpdateRequired(response);
    if (response.status === 401) throw new AccessDenied("Sync relay returned 401");
    if (!response.ok) throw Error("Sync relay returned " + response.status);
    if (seed && response.headers.get("Orbit-Seed") === seed)
      return { page, head: page.cursor, changes: [], inline: response };
    const responsePage = await response.json();
    const { head, changes, compact, encoded } = decodePage(
      responsePage,
      page.cursor,
      packets,
      collection,
    );
    const rows = headers["Orbit-Media-Want"] && responsePage.preview;
    const preview = rows && encoded ? unpackPreview(rows) : rows;
    return { page, head, changes, compact, encoded, ...(preview ? { preview } : {}) };
  }

  async function step(wait, signal) {
    let result;
    try {
      result = await exchange(signal, wait);
    } catch (error) {
      if (error instanceof UpdateRequired) {
        ahead.discard();
        return {
          ...(await store.status()),
          changed: false,
          more: false,
          updateRequired: error.target,
        };
      }
      if (!(error instanceof AccessDenied)) throw error;
      return { ...(await store.status()), changed: false, more: false, accessDenied: true };
    }
    const { head, changes, page, preview } = result;
    if (collection) uploads.stored(page.packets, head);
    const end = page.cursor + changes.length;
    if (collection && packetLimit === deltaWindow && !signal.aborted) {
      if (uploadAhead && end === head) {
        await uploads.pipeline(page, changes, ahead, signal, acceptedBase64);
      } else if (readAhead && end < head) {
        // A grade saved during this request may already need the next
        // exchange. Subsequent writes can accompany a buffered pull.
        if (end < uploads.head || !(await store.status()).pending) ahead.start(end, signal);
      }
    }
    let keys;
    try {
      keys = await applyDeltas(store, changes, collection, signal);
    } catch (error) {
      ahead.discard();
      throw error;
    }
    // Ordered replay is authoritative. A corrupt or obsolete speculative
    // response never stalls catch-up or conceals a committed page.
    if (!signal.aborted && Array.isArray(preview) && preview.length > 0 && preview.length <= 8) {
      try {
        const result = await store.preview(head, preview);
        for (const key of result.changed) keys.add(key);
      } catch {
        // A changed turn or a failed early read falls back to regular replay.
      }
    }
    // Pull ordered replacements and tombstones first. An initial file can
    // fill a gap only when we have caught up with the media stream.
    if (
      !collection &&
      page.seed &&
      store.seedChunk &&
      !changes.length &&
      !keys.size &&
      !signal.aborted
    ) {
      try {
        const bytes = await fetchSeedObject(
          send,
          endpoint,
          token,
          page.seed,
          signal,
          result.inline,
        );
        if (!bytes)
          return { ...(await store.status()), changed: false, more: false, accessDenied: true };
        const installed = await store.seedChunk(page.seed, bytes);
        for (const key of installed.changed) keys.add(key);
      } catch (error) {
        if (!signal.aborted) await store.seedFailed?.(page.seed);
        throw error;
      }
    }
    const status = await store.status();
    if (status.cursor !== end || signal.aborted) ahead.discard();
    uploads.applied(status.cursor);
    return {
      ...status,
      changed: keys.size > 0,
      keys: keys.size ? [channel, ...keys] : [],
      more:
        status.cursor < head ||
        (!collection && (page.scanning === true || !!(status.seedRemaining && store.seedChunk))),
    };
  }
  return { step, exchange, local: async () => store.status() };
}
