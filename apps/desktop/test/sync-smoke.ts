import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localSyncServer } from "./local-sync-server.ts";
import { listen } from "@orbit/api";
import { root, startEngine } from "@orbit/collection/test-engine";

const directory = await mkdtemp(join(tmpdir(), "orbit-sync-"));
const { endpoint, password, withServer } = await localSyncServer(directory);
async function launch(phase: string, profile: string) {
  let engine: ReturnType<typeof startEngine>;
  const api = await listen((command, input) => engine.call(command, input), true);
  try {
    engine = startEngine(join(root, "apps/desktop/test/sync_driver.py"), [], {
      ORBIT_DATA_DIR: join(directory, profile),
      ORBIT_WORKSPACE_URL: api.url,
      ORBIT_TEST_PASSWORD: password,
      ORBIT_TEST_ENDPOINT: endpoint,
      ORBIT_SYNC_PHASE: phase,
      ORBIT_SYNC_FIXTURE: join(directory, "fixture.json"),
      PYTHONPATH: join(root, "packages/collection/test/oracle"),
      ANKI_SINGLE_INSTANCE_KEY: "orbit-sync-" + randomUUID(),
    });
    assert.equal(await engine.closed, 0, phase);
  } finally {
    api.close();
  }
}

await withServer(async () => {
  await launch("upload", "first");
  await launch("download", "second");
  await launch("receive-edits", "first");
  await launch("reconcile", "second");
  await launch("close-transfer", "first");
  await launch("reopen-transfer", "first");
  await launch("defer-on-close", "second");
  await launch("resume-on-open", "second");
});
await launch("offline", "first");
await withServer(async () => {
  await launch("retry", "first");
  await launch("confirm-retry", "second");
});
console.log(
  "Verified two-client sync, conflicts, media and offline recovery. Screenshots:",
  join(directory, "first"),
);
