import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { seedBrowserAppearance } from "./fixtures/browser-appearance.ts";
import { browserCommands } from "../src/native/browser/index.ts";

test("grid font and sort-field direction agree with Anki's rows for both modes and cloze ordinals", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-browser-font-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const { reverse, normal } = seedBrowserAppearance(path);
  using core = openCollection(path);
  const routes = browserCommands(core);
  const input = { query: "", scope: "all" as const, page: 0 };
  core.invoke("SetActiveBrowserColumns", { vals: ["question", "answer", "noteFld", "deck"] });
  for (const mode of ["cards", "notes"] as const) {
    core.invoke("SetConfigBool", { key: "BROWSER_TABLE_SHOW_NOTES_MODE", value: mode === "notes" });
    const rows =
      mode === "cards" ? routes.cardGridSource(input).rows : routes.noteGridSource(input).rows;
    assert.equal(rows.length, mode === "cards" ? 5 : 3);
    for (const row of rows) {
      const stock = core.invoke<{
        fontName: string;
        fontSize: number;
        cells: { isRtl: boolean }[];
      }>("BrowserRowForId", { val: row.id });
      assert.equal(row.appearance?.fontFamily ?? "", stock.fontName);
      assert.equal(row.appearance?.fontSize ?? 0, stock.fontSize);
      assert.deepEqual(
        stock.cells.map((cell) => cell.isRtl),
        [false, false, row.appearance?.sortFieldRtl ?? false, false],
      );
    }
    assert.equal(
      rows.find((r) => r.id === (mode === "cards" ? normal.cards[0] : normal.noteId))?.appearance,
      undefined,
    );
  }
  const filtered = routes.noteGridSource({ ...input, query: "cid:" + reverse.cards[1] });
  assert.equal(filtered.rows[0].appearance?.fontFamily, "Times New Roman");
});
