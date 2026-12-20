import { testDirectory } from "../../../scripts/test/directory.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import { python, root } from "./legacy-engine.ts";
import { readFieldDefinition, readTemplateLayout } from "../src/note-type-editors.ts";

test("both editors match Anki settings, card counts and the writer's revision", async (t) => {
  const dir = testDirectory(t);
  const path = join(dir, "語彙.anki2");
  const oracle = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/note-type-editors.py"), path], {
      encoding: "utf8",
      env: { ...process.env, PYTHONPATH: join(root, "packages/anki.js/test/oracle") },
    }),
  );
  for (const { definition, layout } of oracle) {
    assert.deepEqual(await readFieldDefinition(path, definition.modelId), definition);
    assert.deepEqual(await readTemplateLayout(path, definition.modelId), layout);
  }
  await assert.rejects(readFieldDefinition(path, 1), /no longer/);
});
