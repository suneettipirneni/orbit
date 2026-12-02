import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { noteSortColumns } from "@orbit/contracts";
import { seedDistributions } from "./fixtures/card-distributions.ts";
import { browserCommands } from "../src/native/browser/index.ts";
test("Notes preview follows every Notes sort and selects first siblings in result order", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-note-preview-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  seedDistributions(path);
  using core = openCollection(path);
  const api = browserCommands(core);
  for (const column of noteSortColumns)
    for (const direction of ["asc", "desc"] as const) {
      const sort = { column, direction };
      const search = { query: "", scope: "all" as const, mode: "notes" as const, sort };
      const notes = api.browserMatchIds({ ...search, order: { sort } });
      const first = (nid: number) =>
        Number(
          core.query("SELECT id FROM cards WHERE nid = ? ORDER BY ord, id LIMIT 1", [nid])[0][0],
        );
      assert.deepEqual(api.previewCardIds(search), notes.map(first), `${column} ${direction}`);
      const checked = [notes.at(-1)!, notes[0]];
      assert.deepEqual(
        api.previewCardIds({ ...search, checked }),
        notes.filter((id) => checked.includes(id)).map(first),
      );
      assert.deepEqual(api.previewCardIds({ ...search, checked: [Number.MAX_SAFE_INTEGER] }), []);
    }
});
