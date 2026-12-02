import assert from "node:assert/strict";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listen } from "@orbit/api";
import { root, startEngine } from "@orbit/collection/test-engine";

const directory = await mkdtemp(join(tmpdir(), "orbit-transfer-"));
const files = join(directory, "exports");
await mkdir(files);
for (const phase of ["export", "import", "legacy", "historical", "text", "finder"]) {
  let engine: ReturnType<typeof startEngine>;
  const server = await listen((command, input) => engine.call(command, input), true);
  try {
    engine = startEngine(
      join(root, "apps/desktop/test/transfer_driver.py"),
      [],
      {
        ORBIT_DATA_DIR: join(directory, phase),
        ORBIT_WORKSPACE_URL: server.url,
        ORBIT_TRANSFER_FILES: files,
        ORBIT_TRANSFER_PHASE: phase,
        PYTHONPATH: join(root, "packages/collection/test/oracle"),
        ANKI_SINGLE_INSTANCE_KEY: "orbit-transfer-" + directory.split("/").at(-1) + "-" + phase,
      },
      (event) => {
        if (phase === "finder" && event === "openFixture")
          void engine
            .call("openPackageFile", { path: join(files, "Entire.colpkg") })
            .catch((error) => {
              console.error(error);
              engine.close();
            });
      },
    );
    assert.equal(await engine.closed, 0, phase);
  } finally {
    server.close();
  }
}
console.log("Transfer screenshots and profiles:", directory);
