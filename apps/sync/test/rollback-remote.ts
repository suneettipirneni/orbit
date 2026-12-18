// Use only loopback and a private directory. A fresh download after the
// drill proves the old account still has the original schedule and deck.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { TestContext } from "node:test";
import { python } from "../../../packages/collection/test/legacy-engine.ts";
import { runStockAnki } from "./stock-anki.ts";

export async function originalRemote(t: TestContext, root: string, source: string) {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const address = reservation.address();
  if (!address || typeof address === "string") throw Error("Missing loopback address");
  const endpoint = "http://127.0.0.1:" + address.port + "/";
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  const server = spawn(
    process.env.ORBIT_STOCK_ANKI_PYTHON || python,
    ["-I", "-m", "anki.syncserver"],
    {
      env: {
        PATH: process.env.PATH,
        HOME: root,
        SYNC_BASE: join(root, "remote"),
        SYNC_HOST: "127.0.0.1",
        SYNC_PORT: String(address.port),
        SYNC_USER1: "fixture:disposable",
      },
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  t.after(async () => {
    if (server.exitCode === null && !server.signalCode) {
      server.kill("SIGTERM");
      await once(server, "exit");
    }
  });
  const until = Date.now() + 10000;
  for (;;) {
    if (server.exitCode !== null || Date.now() > until)
      throw Error("Stock sync server did not start.");
    if (
      await fetch(endpoint, { signal: AbortSignal.timeout(500), redirect: "error" }).catch(
        () => null,
      )
    )
      break;
    await delay(50);
  }
  const script = join(import.meta.dirname, "rollback-remote.py");
  runStockAnki(script, ["upload", endpoint, source], null);
  return {
    endpoint,
    verifyRemote(local: string) {
      runStockAnki(script, ["status", endpoint, join(local, "collection.anki2")], null);
      runStockAnki(script, ["download", endpoint, join(root, "readback.anki2")], null);
    },
  };
}
