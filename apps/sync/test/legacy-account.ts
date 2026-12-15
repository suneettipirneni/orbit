import assert from "node:assert/strict";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import type { TestContext } from "node:test";

// Point a valid legacy account at a recorder. A request counts as a leak
// even if the service rejects it before the collection can be uploaded.
export async function legacyAccount(t: TestContext, folder: string) {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    req.resume();
    requests.push(req.url ?? "");
    res.writeHead(503).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === "object");
  const endpoint = "http://127.0.0.1:" + address.port + "/";
  const path = join(folder, ".orbit-sync.json");
  writeFileSync(
    path,
    JSON.stringify({
      account: "previous user",
      hkey: "fixture",
      automatic: true,
      mediaEnabled: true,
      periodicMinutes: 1,
      timeoutSeconds: 30,
      currentEndpoint: "",
      endpoint,
    }),
  );
  return { path, requests, auth: { hkey: "fixture", endpoint, ioTimeoutSecs: 2 } };
}
