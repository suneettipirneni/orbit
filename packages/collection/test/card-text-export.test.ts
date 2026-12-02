import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ExportRequest } from "@orbit/contracts";
import { python } from "./legacy-engine.ts";
import { writeCardText } from "../src/card-text-export.ts";

test("rendered text files match Anki across snapshot schemas, selections, and languages", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-card-text-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  execFileSync(python, [join(import.meta.dirname, "fixtures/card-text-oracle.py"), dir]);
  const cases: (Partial<ExportRequest> & { label: string; snapshot: string; count: number })[] =
    JSON.parse(await readFile(join(dir, "cases.json"), "utf8"));
  const base: ExportRequest = { profile: "Test", format: "cards", include: [] };
  for (const { label, snapshot, count, ...options } of cases) {
    const path = join(dir, snapshot);
    const original = await readFile(path);
    const out = join(dir, label + ".actual");
    assert.equal(await writeCardText(path, out, { ...base, ...options }, "de"), count, label);
    assert.deepEqual(await readFile(out), await readFile(join(dir, label + ".expected")), label);
    assert.deepEqual(await readFile(path), original, "preserve " + snapshot);
  }
  const out = join(dir, "partial.tsv");
  const errorText = await readFile(join(dir, "invalid-error"), "utf8");
  await assert.rejects(writeCardText(join(dir, "invalid.anki2"), out, base, "de"), {
    message: errorText,
  });
  await assert.rejects(readFile(out), { code: "ENOENT" });
  await writeFile(out, "original");
  for (const mode of ["cards", "notes"] as const)
    await assert.rejects(
      writeCardText(join(dir, "collection.anki2"), out, { ...base, selection: { mode, ids: [1] } }),
      /no longer exist/,
    );
  await assert.rejects(writeCardText(join(dir, "collection.anki2"), out, base), { code: "EEXIST" });
  assert.equal(await readFile(out, "utf8"), "original");
});
