// An adapter for any host that can supply an encrypted outbox and atomic
// apply. The browser app proxies this through its private collection owner.
export function createRelayAdapter({
  url,
  token,
  store,
  channel = "collection",
  fetch: send = globalThis.fetch,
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

  let pullThrough = 0;
  async function exchange(signal, wait = false) {
    // A successful POST may return an earlier page than its own echo.
    // Pull through that checkpoint without resending the same batch.
    // A process restart loses only this hint and reuses the original IDs.
    const cursor = pullThrough ? (await store.status()).cursor : 0;
    const page = cursor < pullThrough ? { cursor, packets: [] } : await store.pending();
    // Whitelist the wire fields. Host stores can attach local metadata
    // to an outbox record that must never be sent to the relay.
    const packets = page.packets.map(({ id, body }) => ({ id, body }));
    const response = await send(endpoint.href, {
      method: "POST",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        protocol: channel === "collection" ? 2 : undefined,
        cursor: page.cursor,
        packets,
        wait: wait && !packets.length && !pullThrough,
      }),
    });
    if (!response.ok) throw Error("Sync relay returned " + response.status);
    const { head, changes } = await response.json();
    if (
      !Number.isSafeInteger(head) ||
      head < page.cursor ||
      !Array.isArray(changes) ||
      changes.length > 64 ||
      (!changes.length && head > page.cursor)
    )
      throw Error("Invalid sync page.");
    // Validate the complete cursor sequence before handing any packet to
    // the host. The host authenticates the body inside its local transaction.
    let expected = page.cursor;
    for (const entry of changes) {
      if (
        !entry ||
        (channel === "collection" &&
          !["accepted", "rebased", "conflict", "staged", "legacy"].includes(entry.verdict)) ||
        entry.cursor !== ++expected ||
        entry.cursor > head ||
        typeof entry.id !== "string" ||
        !/^[a-f0-9]{24}$/.test(entry.id) ||
        typeof entry.body !== "string" ||
        entry.body.length > 8 * 1024 * 1024 ||
        entry.body.length < 32 ||
        entry.body.length % 2 ||
        !/^[0-9a-f]+$/.test(entry.body)
      )
        throw Error("Missing or corrupt sync operation.");
    }
    return { page, head, changes };
  }

  async function step(wait, signal) {
    const { head, changes, page } = await exchange(signal, wait);
    if (channel === "collection" && page.packets.length) pullThrough = head;
    const keys = new Set();
    for (const { cursor, id, body, verdict } of changes) {
      if (signal.aborted) throw signal.reason;
      const result = await store.apply(
        cursor,
        channel === "collection" ? { id, body, verdict } : { id, body },
      );
      for (const key of result.changed) keys.add(key);
    }
    const status = await store.status();
    if (status.cursor >= pullThrough) pullThrough = 0;
    return {
      ...status,
      changed: keys.size > 0,
      keys: keys.size ? [channel, ...keys] : [],
      more: status.cursor < head,
    };
  }
  return { step, exchange, local: async () => store.status() };
}
