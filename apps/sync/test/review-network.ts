// Model a stalled host and a lost acknowledgment separately. The latter
// is the hard retry case. The server already owns the grade but the
// returning client cannot tell whether the upload ever arrived.
//
//    request -- 1 s --> real relay commits -- 1 s --> discard first reply
//    retry   -- 1 s --> same operation ID  -- 1 s --> ordered decision
//
// The proxy never opens a packet. It examines only the same opaque IDs
// the self-hosted relay sees. Both endpoints live on the test machine.

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

// Packet loss needs Docker privileges. Keep it opt-in across all three
// workloads so the everyday test suite still runs without Docker.
const standard = ["local", "healthy", "offline", "stalled", "lost-reply", "storm"] as const;
export type Condition = (typeof standard)[number] | "packet-loss";
export const modes: readonly Condition[] =
  process.env.ORBIT_NETEM === "1" ? ["packet-loss"] : standard;

export async function reviewNetwork(url: string, mode: "stalled" | "lost-reply" | "storm") {
  const upstream = new URL(url);
  assert.equal(upstream.hostname, "127.0.0.1");
  let online = true;
  const latency = mode === "storm" ? 25 : 1000;
  let attempts = 0;
  let dropped: string | undefined;
  let retried = false;
  const proxy = createServer(async (input, output) => {
    if (!online) {
      output.destroy();
      return;
    }
    const cancel = new AbortController();
    const { signal } = cancel;
    output.on("close", () => cancel.abort());
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of input) chunks.push(chunk);
      const payload = Buffer.concat(chunks);
      const collection = input.url === upstream.pathname;
      if (collection) attempts++;
      if (mode === "stalled") return;
      const ids: string[] = collection
        ? JSON.parse(payload.toString()).packets.map((packet: { id: string }) => packet.id)
        : [];
      if (dropped && ids.includes(dropped)) retried = true;
      await sleep(latency, undefined, { signal });
      const relay = request({
        hostname: upstream.hostname,
        port: upstream.port,
        path: input.url,
        method: input.method,
        headers: { ...input.headers, host: upstream.host },
        signal,
      });
      // Closing a long poll can race the response event. Keep a listener
      // for cancellation even after once() has removed its own handler.
      relay.on("error", () => output.destroy());
      const response = once(relay, "response");
      relay.end(payload);
      const [reply] = await response;
      const body: Buffer[] = [];
      for await (const chunk of reply) body.push(chunk);
      await sleep(latency, undefined, { signal });
      if (mode === "lost-reply" && !dropped && ids.length && reply.statusCode === 200) {
        dropped = ids[0];
        output.destroy();
        return;
      }
      output.writeHead(reply.statusCode, reply.headers);
      output.end(Buffer.concat(body));
    } catch {
      output.destroy();
    }
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  assert(address && typeof address !== "string");
  return {
    url: "http://127.0.0.1:" + address.port + upstream.pathname,
    setOnline(connected: boolean) {
      // Drop both long polls and in-flight uploads. Cutting Chromium's
      // network here would also disconnect the local collection bridge.
      online = connected;
      if (!connected) proxy.closeAllConnections();
    },
    check() {
      assert(attempts > 0, "No collection request reached the proxy");
      if (mode === "lost-reply") {
        assert(dropped, "No successful upload response was dropped");
        assert(retried, "The dropped operation was never retried");
      }
    },
    async close() {
      const closed = once(proxy, "close");
      proxy.close();
      proxy.closeAllConnections();
      await closed;
    },
  };
}
