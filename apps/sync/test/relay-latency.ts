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
// Each chunk gets its own deadline. This models latency, not congestion.
export async function delayRelay(url: string, rtt: number) {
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
    function forward(from: Socket, to: Socket) {
      from.setNoDelay();
      from.on("error", close);
      from.on("close", close);
      from.on("data", (chunk) => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (!to.destroyed) to.write(chunk);
        }, rtt / 2);
        timers.add(timer);
      });
    }
    sockets.add(downstream);
    forward(downstream, relay);
    forward(relay, downstream);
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
