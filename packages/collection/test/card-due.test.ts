import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { CardFields, StudyClock } from "@orbit/contracts";
import { readCardFields } from "../src/card-fields.ts";
import { readFilteredPreview } from "../src/filtered-preview.ts";
import { python } from "./legacy-engine.ts";

test("card fields and filtered previews match Anki dates, positions and original decks", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-card-due-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const fixture: { clock: StudyClock; rows: [number, CardFields][]; home: string } = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/card-due.py"), path], {
      encoding: "utf8",
    }),
  );
  const db = new DatabaseSync(path, { readOnly: true });
  t.after(() => db.close());
  const version = () => db.prepare("PRAGMA data_version").get()!.data_version;
  const before = version();
  for (const [id, fields] of fixture.rows) {
    assert.deepEqual(await readCardFields(path, id, fixture.clock), fields);
  }
  const samples = fixture.rows
    .toReversed()
    .map(([id]) => ({ id, question: "Q " + id, answer: "A " + id }));
  const result = readFilteredPreview(path, { total: 32, rows: samples, clock: fixture.clock });
  assert.equal(result.total, 32);
  assert.deepEqual(
    result.rows,
    fixture.rows
      .map(([, fields], index) => ({
        ...samples[samples.length - 1 - index],
        interval: index,
        tags: fields.tags,
        deck: fixture.home,
        dueDate: fields.dueDate,
        duePosition: fields.duePosition,
      }))
      .reverse(),
  );
  await assert.rejects(readCardFields(path, 1, fixture.clock), /no longer exists/);
  assert.equal(version(), before);
});
