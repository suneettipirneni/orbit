import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { python, root } from "./legacy-engine.ts";
import { readFieldDefinition, readTemplateLayout } from "../src/note-type-editors.ts";

test("both editors match Anki settings, card counts and the writer's revision", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-editors-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "語彙.anki2");
  const oracle = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/note-type-editors.py"), path], {
      encoding: "utf8",
      env: { ...process.env, PYTHONPATH: join(root, "packages/anki-renderer/test/oracle") },
    }),
  );
  for (const { definition, layout } of oracle) {
    assert.deepEqual(await readFieldDefinition(path, definition.modelId), definition);
    assert.deepEqual(await readTemplateLayout(path, definition.modelId), layout);
  }
  await assert.rejects(readFieldDefinition(path, 1), /no longer/);
});
