import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";

// Delay bytes on both legs of the real protocol, including the responses
// to long polls that were already in flight when a grade was saved.
//
//   author --25 ms--> relay --25 ms--> reader's outstanding poll
//          <--25 ms--       <--25 ms-- reader's next request
//
// Sleeping before each application call would miss the return leg of
// that outstanding poll. Sleeping serially per chunk would penalize a
// larger packet for the number of reads made by the operating system.
// Each direction has one shared bandwidth budget. Parallel requests
// on separate sockets compete for the same link. Charge bytes once
// and add propagation delay after scheduling their transmission.
export async function delayRelay(url: string, rtt: number, mbps = Infinity) {
  const upload = linkDelay(rtt, mbps);
  const download = linkDelay(rtt, mbps);
  const upstreamPort = Number(new URL(url).port);
  const sockets = new Set<Socket>();
  const proxy = createServer((downstream) => {
    const relay = connect(upstreamPort, "127.0.0.1");
    const timers = new Set<ReturnType<typeof setTimeout>>();
    function close() {
      downstream.destroy();
      relay.destroy();
      sockets.delete(downstream);
      for (const timer of timers) clearTimeout(timer);
    }
    function forward(from: Socket, to: Socket, delay: (bytes: number) => number) {
      // Node timers with different delays can wake out of order after
      // an event-loop stall. TCP must still receive every byte in order.
      const queue: { chunk: Buffer; ready: boolean }[] = [];
      from.setNoDelay();
      from.on("error", close);
      from.on("close", close);
      from.on("data", (chunk) => {
        const entry = { chunk, ready: false };
        queue.push(entry);
        const timer = setTimeout(() => {
          timers.delete(timer);
          entry.ready = true;
          while (!to.destroyed && queue[0]?.ready) to.write(queue.shift()!.chunk);
        }, delay(chunk.byteLength));
        timers.add(timer);
      });
    }
    sockets.add(downstream);
    forward(downstream, relay, upload);
    forward(relay, downstream, download);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string") throw Error("No loopback address");
  const local = new URL(url);
  local.port = String(address.port);
  return {
    url: local.href,
    async close() {
      const done = once(proxy, "close");
      proxy.close();
      for (const socket of sockets) socket.destroy();
      await done;
    },
  };
}

// Reserve transmission time across all sockets on one side of the
// proxy. A quiet link accumulates no credit for the next burst.
export function linkDelay(rtt: number, mbps: number, now = () => performance.now()) {
  const bytesPerMs = (mbps * 1_000_000) / 8 / 1000;
  let free = 0;
  return (bytes: number) => {
    const start = now();
    free = Math.max(free, start) + bytes / bytesPerMs;
    return Math.ceil(free - start + rtt / 2);
  };
}
