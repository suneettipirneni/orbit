import { EventEmitter, once } from "node:events";
import assert from "node:assert/strict";
import test from "node:test";
import { previewSession } from "../src/card-preview.ts";

test("a slow card validation cannot reopen a closed preview or replace a newer selection", async () => {
  const validation = new EventEmitter();
  const opened: number[] = [];
  const previews = previewSession(
    () => {
      throw Error("An unscoped preview does not run a search");
    },
    (id) => (id === 1 ? once(validation, "ready") : Promise.resolve()),
    async (id) => {
      opened.push(id);
    },
  );
  const slow = previews.show(1);
  await previews.show(2);
  const closed = previews.show(1);
  previews.clear();
  validation.emit("ready");
  await Promise.all([slow, closed]);
  assert.deepEqual(opened, [2]);
});

test("Notes preview preserves mode and sort through the session and opens the first sorted card", async () => {
  const search = {
    mode: "notes" as const,
    query: "tag:example",
    scope: "all" as const,
    sort: { column: "noteFld" as const, direction: "desc" as const },
    checked: [20, 10],
  };
  const opened: number[] = [];
  const previews = previewSession(
    async (command, input) => {
      assert.equal(command, "previewCardIds");
      assert.deepEqual(input, search);
      return [101, 201] as never;
    },
    async () => {},
    async (id) => {
      opened.push(id);
    },
  );
  await previews.show(201, search);
  assert.deepEqual(opened, [101]);
});

test("an inspected note starts at its position and keeps adjacent sorted notes", async () => {
  const previews = previewSession(
    async () => [301, 201, 101] as never,
    async () => {},
    async (id, cursor) => {
      assert.equal(id, 201);
      assert.ok(cursor);
      assert.equal(cursor.index, 1);
      assert.equal(cursor.total, 3);
      assert.equal(previews.at(cursor.token, 0), 301);
      assert.equal(previews.at(cursor.token, 2), 101);
    },
  );
  await previews.show(201, {
    mode: "notes",
    query: "",
    scope: "all",
    sort: { column: "noteFld", direction: "desc" },
  });
});

test("following requires a browser-owned preview and cannot reopen after closing", async () => {
  const validation = new EventEmitter();
  const opened: { id: number; follow?: boolean }[] = [];
  const previews = previewSession(
    async () => [101, 201] as never,
    async (id) => {
      if (id === 201) await once(validation, "ready");
    },
    async (id, _cursor, follow) => {
      opened.push({ id, follow });
    },
  );
  const search = { query: "", scope: "all" as const };
  await previews.show(101, search, true);
  assert.deepEqual(opened, []);
  await previews.show(101);
  await previews.show(101, search, true);
  assert.equal(opened.length, 1, "standalone previews do not follow browser focus");
  await previews.show(101, search);
  await previews.show(101, search, true);
  assert.deepEqual(opened.at(-1), { id: 101, follow: false });
  const pending = previews.show(201, search, true);
  await new Promise<void>((resolve) => setImmediate(resolve));
  previews.clear();
  validation.emit("ready");
  await pending;
  assert.equal(opened.length, 2);
});

test("preview steps publish their browser scope and reflected focus preserves the checked sequence", async () => {
  const locations: unknown[] = [];
  let opened = 0;
  let token = "";
  const search = {
    query: "tag:test",
    scope: "all" as const,
    mode: "notes" as const,
    checked: [10, 30],
  };
  const previews = previewSession(
    async () => [101, 301] as never,
    async () => {},
    async (_id, cursor) => {
      opened++;
      token = cursor!.token;
    },
    (location) => locations.push(location),
  );
  await previews.show(101, search);
  assert.equal(previews.at(token, 1), 301);
  assert.deepEqual(locations, [{ cardId: 301, search }]);
  await previews.show(301, { ...search, checked: undefined }, true);
  assert.equal(opened, 1);
  assert.equal(previews.at(token, 0), 101);
  previews.clear();
  assert.throws(() => previews.at(token, 1), /ended/);
  assert.equal(locations.length, 2);
});
