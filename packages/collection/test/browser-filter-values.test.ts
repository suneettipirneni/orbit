import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readBrowserFilterValues } from "../src/browser-filter-values.ts";
import { python } from "./legacy-engine.ts";

test("browser filter suggestions match Anki's registries and include searchable tag parents", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-browser-values-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  const expected = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/browser-filter-values.py"), path], {
      encoding: "utf8",
    }),
  );
  assert.ok(expected.tag.includes("Unused::Registry"));
  for (const field of ["deck", "tag", "note", "card"] as const)
    assert.deepEqual(await readBrowserFilterValues(path, field), expected[field], field);
});
