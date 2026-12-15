import assert from "node:assert/strict";
import { DatabaseSync as SQLite } from "node:sqlite";
import test from "node:test";
import type { CoreCollection } from "@orbit/anki-core";
import { desktopSites } from "./writers/desktop-sites.ts";

// The audit reads this function's source. It must never execute SQL or
// open a database. Use real bridge types to test symbol resolution through
// a renamed import, a destructured method and a method stored on an object.
export function example(core: CoreCollection, method: string, flags: { readOnly?: boolean }) {
  const { query: run, invoke: call } = core;
  const select = "UPDATE cards SET flags=0";
  run(select);
  run("SELECT id FROM cards");
  const commands = { raw: core.invokeRaw };
  commands.raw(method, Buffer.alloc(0));
  call(method);
  core["invokeAsync"](method);
  new SQLite("copy", { ...flags, readOnly: true });
  new SQLite("live", { readOnly: true, ...flags });
}

test("renaming a native writer cannot remove it from the review list", () => {
  assert.deepEqual(desktopSites(new Map([[import.meta.filename, "sample"]])), [
    "sample invoke method",
    "sample invokeAsync method",
    "sample invokeRaw method",
    'sample open "live"',
    "sample query select",
  ]);
});
