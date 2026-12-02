import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { listen } from "@orbit/api";
import { root, startEngine } from "@orbit/collection/test-engine";
for (const suite of [
  "maintenance",
  "media",
  "template",
  "fields",
  "catalog",
  "structure",
  "scheduling",
  "deletion",
  "organization",
  "custom_study",
  "replace",
  "duplicate",
  "note_marks",
  "review_content",
  "repeat_entry",
]) {
  const directory = await mkdtemp(join(tmpdir(), "orbit-" + suite + "-"));
  let engine: ReturnType<typeof startEngine>;
  const server = await listen((command, input) => engine.call(command, input), true);
  try {
    engine = startEngine(join(root, "apps/desktop/test/" + suite + "_driver.py"), [], {
      ORBIT_DATA_DIR: directory,
      ORBIT_WORKSPACE_URL: server.url,
      PYTHONPATH: [
        join(root, "packages/collection/test/oracle"),
        join(root, "packages/collection/test"),
      ].join(delimiter),
      ANKI_SINGLE_INSTANCE_KEY: "orbit-maint-" + directory.split("/").at(-1),
    });
    assert.equal(await engine.closed, 0);
  } finally {
    server.close();
  }
  console.log(suite, "screenshots and disposable profile:", directory);
}
