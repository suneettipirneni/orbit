import assert from "node:assert/strict";
import test from "node:test";
import { createCardBrowser, type CardBrowserHost } from "../src/browser.ts";

function fixture() {
  const ids = Array.from({ length: 125 }, (_, i) => String(9223372036854775807n - BigInt(i)));
  const open = new Set<string>();
  let sequence = 0;
  const host: CardBrowserHost = {
    async openCardSearch() {
      const token = String(++sequence);
      open.add(token);
      return JSON.stringify({ token, total: ids.length });
    },
    async readCardPage(token, offset, before, limit) {
      assert.ok(limit > 0 && limit <= 60);
      if (token && !open.has(token)) throw Error("Search ended");
      assert.equal(before, token || offset === 0 ? null : ids[offset - 1]);
      const page = ids.slice(offset, offset + limit);
      const rows = page.map((id) => ({
        id,
        deck: "A\x1fB",
        title: "",
        tags: " test Marked ",
        queue: 0,
      }));
      return JSON.stringify({
        rows,
        consumed: page.length,
        total: token || offset ? undefined : ids.length,
      });
    },
    async endSearch(token) {
      open.delete(token);
    },
    async filterValues(field) {
      if (field === "deck") return ["Zoo\x1fA", "Birds 10", "Birds 2"];
      return ["leaf::stem::bud", "LEAF::Stem", "leaf::stem"];
    },
  };
  return { host, ids, open, browser: createCardBrowser(host) };
}

test("catalogs use natural sort, deduplicate case and include parent tags", async () => {
  const { browser } = fixture();
  assert.deepEqual(await browser.filterValues("deck"), ["Birds 2", "Birds 10", "Zoo::A"]);
  assert.deepEqual(await browser.filterValues("tag"), ["leaf", "leaf::stem", "leaf::stem::bud"]);
  assert.deepEqual(await browser.filterValues("note"), ["leaf::stem", "leaf::stem::bud"]);
});

test("keyset pages and filtered snapshots keep exact IDs and release their handles", async () => {
  const { ids, open, browser } = fixture();
  const all = await browser.browse("", "", null);
  const filtered = await browser.browse("Item", "tag:marked", "42");
  const preview = await browser.preview("Item", null);
  assert.equal(open.size, 1);
  assert.equal(preview.total, 125);
  assert.deepEqual(preview.rows[0], {
    id: ids[0],
    deck: "A › B",
    title: "Untitled card",
    marked: true,
    queue: 0,
  });
  for (const first of [all, filtered]) {
    assert.equal(first.rows.length, 60);
    const second = await browser.next(first.cursor!);
    const last = await browser.next(second.cursor!);
    assert.equal(last.cursor, undefined);
    assert.equal(last.total, 125);
    assert.deepEqual(
      [...first.rows, ...second.rows, ...last.rows].map((row) => row.id),
      ids,
    );
  }
  assert.equal(open.size, 0);
  const cancelled = await browser.browse("", "", "42");
  await browser.close(cancelled.cursor!);
  await assert.rejects(browser.next(cancelled.cursor!), /Search ended/);
});

test("empty pages stop and a failed first read releases its snapshot", async () => {
  const { host, open, browser } = fixture();
  host.readCardPage = async () => JSON.stringify({ rows: [], total: 0, consumed: 0 });
  assert.deepEqual(await browser.browse("", "", null), { rows: [], total: 0 });
  host.readCardPage = async () => {
    throw Error("Lost profile");
  };
  await assert.rejects(browser.browse("test", "", null), /Lost profile/);
  assert.equal(open.size, 0);
});

test("small previews request only visible cards and close filtered cursors", async () => {
  const { browser, host, open, ids } = fixture();
  const read = host.readCardPage;
  const limits: number[] = [];
  host.readCardPage = (...args) => {
    limits.push(args[3]);
    return read(...args);
  };
  for (const [term, deck, limit] of [
    ["", null, 4],
    ["", "1", 6],
    ["note:Basic", null, 1],
  ] as const) {
    const preview = await browser.preview(term, deck, limit);
    assert.equal(preview.total, ids.length);
    assert.deepEqual(
      preview.rows.map((r) => r.id),
      ids.slice(0, limit),
    );
    assert.equal(open.size, 0);
  }
  await browser.browse("", "", null);
  assert.deepEqual(limits, [4, 6, 1, 60]);
});
