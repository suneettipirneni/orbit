import assert from "node:assert/strict";
import test from "node:test";
import { appendRows, browserCount, browserItem } from "../src/browser-rows.ts";

test("browser pages share complete blocks and preserve short pages and older snapshots", () => {
  const rows = Array.from({ length: 725 }, (_, i) => ({
    id: String(i),
    deck: "",
    title: "",
    queue: 0,
    marked: false,
  }));
  const page = (start: number, end: number) => ({ rows: rows.slice(start, end), total: 800 });
  const empty = appendRows(page(0, 0));
  const first = appendRows(page(0, 280), empty);
  const short = appendRows(page(280, 281), first);
  const next = appendRows(page(281, 281), short);
  const last = appendRows(page(281, rows.length), next);
  assert.equal(browserCount(empty), 0);
  assert.equal(browserCount(last), rows.length);
  assert.equal(last.total, 800);
  assert.equal(first.blocks[0], last.blocks[0]);
  assert.equal(browserItem(first, 280), undefined);
  assert.equal(browserItem(short, 280), rows[280]);
  for (const [i, row] of rows.entries()) assert.equal(browserItem(last, i), row);
});
