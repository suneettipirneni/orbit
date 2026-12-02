import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { python } from "@orbit/collection/test-engine";

export async function localSyncServer(directory: string) {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const endpoint = "http://127.0.0.1:" + port + "/";
  const password = randomUUID();
  async function withServer(
    run: (whilePaused: (exercise: () => Promise<void>) => Promise<void>) => Promise<void>,
  ) {
    const sync = spawn(python, ["-m", "anki.syncserver"], {
      env: {
        ...process.env,
        SYNC_BASE: join(directory, "server"),
        SYNC_HOST: "127.0.0.1",
        SYNC_PORT: String(port),
        SYNC_USER1: "orbit:" + password,
        RUST_LOG: "warn",
      },
      stdio: ["ignore", "inherit", "inherit"],
    });
    const stopped = once(sync, "exit");

    try {
      let ready = false;
      for (let attempt = 0; attempt < 60 && sync.exitCode === null; attempt++) {
        try {
          await fetch(endpoint, { signal: AbortSignal.timeout(500) });
          ready = true;
          break;
        } catch {
          await delay(100);
        }
      }
      assert.ok(ready && sync.exitCode === null, "Loopback sync server did not start");
      await run(async (exercise) => {
        assert.ok(sync.kill("SIGSTOP"));
        try {
          await exercise();
        } finally {
          sync.kill("SIGCONT");
        }
      });
    } finally {
      sync.kill();
      await stopped;
    }
  }

  return { endpoint, password, withServer };
}
