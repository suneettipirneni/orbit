import { readEditableNote } from "../src/editable-note.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { CardSortColumn, CardGridRow, CardResults, StudyClock } from "@orbit/contracts";
import { python, root, startEngine } from "./legacy-engine.ts";
import { readCardGridPage, readBrowserCards } from "../src/card-grid-page.ts";

test("card grid values and full-result ordering agree with Anki's stock browser", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-grid-columns-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  const expected: {
    reference: CardResults;
    clock: StudyClock;
    cells: Record<string, Record<string, string>>;
    orders: Record<string, Record<string, number[]>>;
  } = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/card-grid.py"), path], {
      encoding: "utf8",
    }),
  );
  const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [path]);
  try {
    await engine.call("collectionReadContext", {});
    const query = "cid:" + Object.keys(expected.cells).join(",");
    const search = () =>
      engine.call("cardGridSource", { query, scope: "all", page: 0, includeAnswer: true });
    const reference = await readBrowserCards(path, async () => ({
      ...(await search()),
      clock: expected.clock,
    }));
    // Anki samples FSRS at wall-clock time in two separate processes.
    // Compare the probability at browser precision and all other fields exactly.
    const displayValues = (page: CardResults) => ({
      ...page,
      rows: page.rows.map((row) => ({
        ...row,
        retrievability: row.retrievability === null ? null : Math.round(row.retrievability * 100),
      })),
    });
    assert.deepEqual(displayValues(reference), displayValues(expected.reference));
    const small = (page: number) =>
      readBrowserCards(path, () =>
        engine.call("cardGridSource", {
          query,
          scope: "all",
          page,
          pageSize: 3,
          includeRetrievability: false,
        }),
      );
    const first = await small(0);
    const last = await small(99);
    assert.deepEqual(
      [first.total, first.pageSize, first.rows.length, last.page, last.rows.length],
      [4, 3, 3, 1, 1],
    );
    assert.deepEqual(
      [...first.rows, ...last.rows].map((row) => row.id),
      reference.rows.map((row) => row.id),
    );
    assert.ok(first.rows.every((row) => row.retrievability === null && !("answer" in row)));
    const page = await readCardGridPage(path, search);
    assert.equal(page.rows.length, Object.keys(expected.cells).length);
    const pct = (value: number | null) => (value === null ? "" : Math.round(value * 100) + "%");
    for (const row of page.rows) {
      const cells = expected.cells[row.id];
      assert.equal(row.answer, cells.answer);
      assert.equal(row.noteFld, cells.noteFld);
      for (const [key, time] of [
        ["noteCrt", row.noteId],
        ["noteMod", row.noteMod * 1000],
        ["cardMod", row.cardMod * 1000],
      ] as const) {
        assert.equal(Math.floor(time / 60000), Date.parse(cells[key].replace(" @ ", "T")) / 60000);
      }
      assert.equal(row.cardEase === null ? "(new)" : pct(row.cardEase), cells.cardEase);
      assert.equal(row.originalPosition?.toString() ?? "", cells.originalPosition);
      assert.equal(pct(row.retrievability), cells.retrievability);
      assert.equal(
        pct(row.difficulty === null ? null : (row.difficulty - 1) / 9),
        cells.difficulty,
      );
      assert.equal(
        row.stability === null ? "" : (row.stability * 24).toFixed(1) + " hours",
        cells.stability.replace(/[\u2068\u2069]/g, ""),
      );
    }
    for (const [column, orders] of Object.entries(expected.orders)) {
      for (const direction of ["asc", "desc"] as const) {
        const sort = { column: column as CardSortColumn, direction };
        const rows: CardGridRow[] = [];
        for (const page of [0, 1]) {
          const result = await readCardGridPage(path, () =>
            engine.call("cardGridSource", { query: "", scope: "all", page, sort }),
          );
          rows.push(...result.rows);
        }
        assert.deepEqual(
          rows.map((row) => row.id),
          orders[direction],
          column + " " + direction,
        );
      }
    }
    let calls = 0;
    const edited = await readCardGridPage(path, async () => {
      const result = await search();
      if (++calls === 1) {
        const draft = await readEditableNote(path, { cardId: result.rows[0].id });
        await engine.call("saveNote", {
          noteId: draft.id,
          revision: draft.revision,
          fields: ["Changed", "Newest answer"],
          tags: "",
        });
      }
      return result;
    });
    assert.equal(calls, 2);
    assert.equal(edited.rows[0].answer, "Reply · Newest answer");
  } finally {
    engine.close();
    await engine.closed;
  }
});
