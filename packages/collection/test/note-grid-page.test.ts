import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { noteSortColumns, type NoteColumnKey, type NoteSortColumn } from "@orbit/contracts";
import { startEngine, python, root } from "./legacy-engine.ts";
import { readNoteGridPage } from "../src/note-grid-page.ts";

test("all Notes columns and full-result sort orders agree with Anki for mixed sibling cards", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-note-grid-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const expected: {
    cards: number[];
    cells: Record<string, Record<NoteColumnKey, string>>;
    orders: Record<NoteSortColumn, Record<"asc" | "desc", number[]>>;
  } = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/note-grid.py"), path], {
      encoding: "utf8",
    }),
  );
  const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [path]);
  try {
    await engine.call("collectionReadContext", {});
    const query = { query: "cid:" + expected.cards.join(","), scope: "all" as const, page: 0 };
    const source = () =>
      engine.call("noteGridSource", { ...query, includeFaces: true, includeRetrievability: true });
    const result = await readNoteGridPage(path, source);
    assert.equal(result.total, Object.keys(expected.cells).length);
    const pct = (fraction: number | null | undefined) =>
      fraction == null ? "" : Math.round(fraction * 100) + "%";
    for (const row of result.rows) {
      const cells = expected.cells[row.id];
      assert.deepEqual(
        [
          row.title,
          row.noteType,
          row.tags.join(" "),
          String(row.cardCount),
          String(row.reviews),
          String(row.lapses),
          row.question,
          row.answer,
          row.deck,
          row.cardEase === null ? "(new)" : pct(row.cardEase),
          String(row.originalPosition ?? ""),
          pct(row.retrievability),
          pct(row.difficulty === null ? null : (row.difficulty - 1) / 9),
        ],
        [
          cells.noteFld,
          cells.noteType,
          cells.tags,
          cells.template,
          cells.reviews,
          cells.lapses,
          cells.question,
          cells.answer,
          cells.deck,
          cells.cardEase,
          cells.originalPosition,
          cells.retrievability,
          cells.difficulty,
        ],
      );
      assert.equal(
        row.stability === null ? "" : (row.stability * 24).toFixed(1) + " hours",
        cells.stability.replace(/[\u2068\u2069]/gu, ""),
      );
      assert.equal(
        row.intervalDays === null ? "" : Math.round(row.intervalDays) + " days",
        cells.intervalDays.replace(/[\u2068\u2069]/gu, ""),
      );
      assert.equal(
        row.due === null
          ? ""
          : new Intl.DateTimeFormat("en-CA", {
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).format(row.due * 1000),
        cells.due,
      );
      for (const [value, native] of [
        [row.id, cells.noteCrt],
        [row.noteMod * 1000, cells.noteMod],
        [row.cardMod! * 1000, cells.cardMod],
      ] as const)
        assert.equal(Math.floor(value / 60000), Date.parse(native.replace(" @ ", "T")) / 60000);
    }
    const lazy = await engine.call("noteGridSource", query);
    assert.ok(
      lazy.rows.every(
        (row) => !("question" in row) && !("answer" in row) && !("retrievability" in row),
      ),
    );
    assert.deepEqual(Object.keys(expected.orders).sort(), [...noteSortColumns].sort());
    for (const column of noteSortColumns) {
      for (const direction of ["asc", "desc"] as const) {
        const ids = [];
        for (const page of [0, 1]) {
          const result = await readNoteGridPage(path, () =>
            engine.call("noteGridSource", {
              query: "",
              scope: "all",
              page,
              sort: { column, direction },
            }),
          );
          ids.push(...result.rows.map((note) => note.id));
        }
        assert.deepEqual(ids, expected.orders[column][direction], column + " " + direction);
      }
    }
  } finally {
    engine.close();
    await engine.closed;
  }
});
