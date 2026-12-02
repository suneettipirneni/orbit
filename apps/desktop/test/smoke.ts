import { strict as assert } from "node:assert";
import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listen } from "@orbit/api";
import { root, startEngine } from "@orbit/collection/test-engine";

const base = await mkdtemp(join(tmpdir(), "orbit-native-smoke-"));
for (let launch = 1; launch <= 2; launch++) {
  let engine: ReturnType<typeof startEngine>;
  const server = await listen((command, input) => engine.call(command, input), true);
  engine = startEngine(join(root, "apps/desktop/test/window_driver.py"), [], {
    ORBIT_DATA_DIR: base,
    PYTHONPATH: join(root, "packages/collection/test/oracle"),
    ORBIT_WORKSPACE_URL: server.url,
    ANKI_SINGLE_INSTANCE_KEY: "orbit-smoke-" + base.split("/").at(-1),
  });
  try {
    assert.equal(await engine.closed, 0, "Launch " + launch + " failed");
  } finally {
    server.close();
  }
}
assert.ok((await stat(join(base, "reviewed.marker"))).isFile());
const reopened = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [
  join(base, "User 1", "collection.anki2"),
]);
try {
  const saved = await reopened.call("cardGridSource", {
    query: '"Back:Jupiter, a gas giant"',
    scope: "all",
    page: 0,
  });
  const moved = await reopened.call("cardGridSource", {
    query: "deck:Astronomy::Observations flag:4 tag:fieldwork::spring",
    scope: "all",
    page: 0,
  });
  assert.equal(moved.total, 2, "Moved cards should persist after closing Orbit");
  assert.equal(saved.total, 1, "Edited note should persist after closing the desktop app");
} finally {
  reopened.close();
  await reopened.closed;
}
console.log("Verified two native launches. Screenshots and disposable collection:", base);
