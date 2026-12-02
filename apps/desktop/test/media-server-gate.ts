import { createServer, request } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

// Hold media requests while the same server continues collection sync normally.
export async function mediaServerGate(endpoint: string) {
  let blocked = false;
  const pending = new Set<() => void>();
  const proxy = createServer((incoming, outgoing) => {
    const forward = () => {
      if (outgoing.destroyed) return;
      const remote = request(
        new URL(incoming.url!, endpoint),
        {
          method: incoming.method,
          headers: incoming.headers,
        },
        (result) => {
          outgoing.writeHead(result.statusCode!, result.headers);
          result.pipe(outgoing);
        },
      );
      remote.on("error", () => outgoing.destroy());
      outgoing.on("close", () => remote.destroy());
      incoming.pipe(remote);
    };
    if (blocked && incoming.url?.includes("/msync/")) {
      pending.add(forward);
      outgoing.once("close", () => pending.delete(forward));
    } else forward();
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  return {
    endpoint: "http://127.0.0.1:" + (proxy.address() as AddressInfo).port + "/",
    block() {
      blocked = true;
    },
    held() {
      return pending.size > 0;
    },
    release() {
      blocked = false;
      for (const forward of pending) forward();
      pending.clear();
    },
    close() {
      proxy.closeAllConnections();
      proxy.close();
    },
  };
}
