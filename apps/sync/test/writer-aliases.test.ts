import assert from "node:assert/strict";
import { DatabaseSync as SQLite } from "node:sqlite";
import test from "node:test";
import type { CoreCollection } from "@orbit/anki-core";
import { auditPair } from "./writers/audit.ts";
import { fixture } from "./fixture.ts";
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

// A plugin adapter may erase a method's original signature when it
// accepts several backends. Only the source still connects these calls
// to the collection. Never execute the adapter during inventory.
type Dispatch = (method: string, payload?: object) => unknown;
export function plugin(core: CoreCollection, method: string, args: [string]) {
  const key = "query";
  const sql: (statement: string) => unknown = core[key];
  const run = sql;
  run("DELETE FROM notes");
  run("SELECT id FROM notes");
  const modify = run.bind(core, "UPDATE cards SET flags = 2");
  modify();
  const { invoke: command }: { invoke: Dispatch } = core;
  command.call(core, method);
  (core.invokeAsync as Dispatch).apply(core, args);
  const commands = { raw: core.invokeRaw as unknown as Dispatch };
  const { raw } = commands;
  raw("ImportAnkiPackage");
  const Open: new (path: string) => object = SQLite;
  new Open("plugin");

  // Identical spelling in another scope must not inherit the alias.
  function ordinary(run: Dispatch) {
    run("INSERT INTO cards");
  }
  return ordinary;
}

// A runtime key survives even if the adapter erases the callable type.
// Its first argument can be SQL or a command, so always request review.
export function runtime(core: CoreCollection, operation: keyof CoreCollection, input: string) {
  const write = core[operation] as Dispatch;
  write(input);
  const unrelated = { render: (value: string) => value.toUpperCase() };
  unrelated["render"](input);
}

// The initial function is harmless. A plugin may replace it before
// calling a saved callback, even if the callback appears first in source.
// The two possible bindings need separate SQL argument lists.
export function replaceable(core: CoreCollection, enabled: boolean, fallback: Dispatch) {
  let run = fallback;
  const invoke = () => run("INSERT INTO cards");
  if (enabled) run = core.query.bind(core) as unknown as Dispatch;
  else run = core.query.bind(core, "DELETE FROM notes") as unknown as Dispatch;
  return invoke;
}

export function branch(core: CoreCollection, enabled: boolean, fallback: Dispatch, input: string) {
  let send: Dispatch = fallback;
  let cycle = send;
  send = enabled ? core.invoke : cycle;
  cycle = send;
  cycle.call(core, input);
  // A different symbol in a nested scope is a plain callback.
  return (cycle: Dispatch) => cycle("ignored");
}

// Bracket and dot access name the same slot, including through an alias.
// Another object with the same property name must stay out of the inventory.
export function replaceMethod(core: CoreCollection, fallback: Dispatch) {
  const adapter = { send: fallback };
  const other = { send: fallback };
  const alias = adapter;
  const key = "send";
  const save = () => alias.send("UPDATE notes SET flags=0");
  adapter[key] = core.query as unknown as Dispatch;
  other.send("ignored");
  return save;
}

// A plugin installs callbacks after a view has already saved the handler.
// Every reachable slot needs review, while unrelated slots stay private.
export function install(core: CoreCollection, fallback: Dispatch, key: "primary" | "secondary") {
  const actions = { primary: fallback, secondary: fallback, cancel: fallback };
  const alias = actions;
  const later = () => {
    alias.primary("ALTER TABLE notes");
    alias.secondary("CREATE TABLE draft");
    alias.cancel("ignored");
  };
  actions[key] = core.query as unknown as Dispatch;
  const bridge = { send: fallback, load: fallback, ignore: fallback };
  const load = core.invokeRaw as unknown as Dispatch;
  const handlers = { load };
  Object.assign(bridge, handlers, { send: core.invokeRaw as unknown as Dispatch });
  bridge.load("ReadAdapter");
  bridge.send("SaveAdapter");
  bridge.ignore("ignored");
  const table = { applyEdit: fallback, ignore: fallback };
  Reflect.set(table, "applyEdit", core.invokeRaw);
  table.applyEdit("ApplyAdapter");
  table.ignore("ignored");
  return later;
}

// The adapter receives a key from outside the type system. The runtime
// string could replace either callback, but a prefix restricts the second
// adapter to its save methods. Neither assignment reaches the other object.
export function dynamicKey(core: CoreCollection, fallback: Dispatch, key: string) {
  const handlers = { edit: fallback, undo: fallback };
  Reflect.set(handlers, key, core.invokeRaw);
  handlers.edit("RuntimeEdit");
  handlers.undo("RuntimeUndo");
  const scoped = { saveNote: fallback, cancel: fallback };
  Reflect.set(scoped, `save${key}` as const, core.invokeRaw);
  scoped.saveNote("RuntimeSave");
  scoped.cancel("ignored");
}

// Cover the direct spelling fallback as well. Even a wrapper with no
// link back to a declaration in anki-core must remain visible.
export function indirect(core: CoreCollection, dispatch: Dispatch, statement: string) {
  const adapter = { query: dispatch };
  adapter.query("REPLACE INTO notes");
  const raw: Dispatch = core.invokeRaw as unknown as Dispatch;
  const alias = { raw };
  alias.raw("GetOrCreateFilteredDeck");
  core.query.bind(core, "DROP TABLE temp.draft")();
  Reflect.apply(core.query, core, [statement]);
  Reflect.apply(core.query, core, ["SELECT id FROM notes"]);
  Reflect.construct(SQLite, ["reflect"]);
  Reflect.construct(SQLite, ["snapshot", { readOnly: true }]);
}

// The inventory below inspects these same calls. Execute them only
// on disposable replicas to check the other half of the contract. Capture
// must run inside the native write even when the JS type has been erased.
test("bound SQL, a replaced method and an indirect command replay only after a successful retry", async (t) => {
  const { db, peer, auditRetry } = await auditPair(fixture(t));
  const [[cid, nid]] = db.query("SELECT id, nid FROM cards ORDER BY id LIMIT 1");
  const run: (sql: string, args: Parameters<CoreCollection["query"]>[1]) => unknown = db.query;
  const update = run.bind(db, "UPDATE cards SET flags=? WHERE id=?");
  await auditRetry(() => update([3, cid]));
  assert.deepEqual(peer.db.query("SELECT flags FROM cards WHERE id=?", [cid]), [[3]]);

  const adapter: { write: typeof run } = { write: () => undefined };
  const saveFlags = () => adapter["write"]("UPDATE cards SET flags=? WHERE id=?", [4, cid]);
  adapter.write = db.query.bind(db);
  await auditRetry(saveFlags);
  assert.deepEqual(peer.db.query("SELECT flags FROM cards WHERE id=?", [cid]), [[4]]);

  const disconnected: typeof run = () => {
    throw Error("No writer installed");
  };
  const callbacks = { edit: disconnected, alternate: disconnected };
  const setFlags = (flags: number) =>
    callbacks.edit("UPDATE cards SET flags=? WHERE id=?", [flags, cid]);
  Object.assign(callbacks, { edit: db.query.bind(db) });
  await auditRetry(() => setFlags(5));
  callbacks.edit = disconnected;
  const runtimeKey: string = "edit";
  Reflect.set(callbacks, runtimeKey, db.query.bind(db));
  await auditRetry(() => setFlags(6));
  callbacks.edit = disconnected;
  const slot: keyof typeof callbacks = cid ? "edit" : "alternate";
  callbacks[slot] = db.query.bind(db);
  await auditRetry(() => callbacks[slot]("UPDATE cards SET flags=? WHERE id=?", [7, cid]));
  assert.deepEqual(peer.db.query("SELECT flags FROM cards WHERE id=?", [cid]), [[7]]);

  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = "Updated through an adapter";
  let send: Dispatch = () => {
    throw Error("Adapter has not been connected");
  };
  const method: string = "UpdateNotes";
  const save = () => send.call(db, method, { notes: [note] });
  send = db.invoke;
  await auditRetry(save);
  assert.equal(peer.db.invoke<typeof note>("GetNote", { nid }).fields[0], note.fields[0]);
});

test("renaming a native writer cannot remove it from the review list", () => {
  assert.deepEqual(desktopSites(new Map([[import.meta.filename, "sample"]])), [
    "sample computed operation input",
    "sample invoke input",
    ...Array(3).fill("sample invoke method"),
    "sample invokeAsync args",
    "sample invokeAsync method",
    'sample invokeRaw "ApplyAdapter"',
    'sample invokeRaw "GetOrCreateFilteredDeck"',
    'sample invokeRaw "ImportAnkiPackage"',
    'sample invokeRaw "ReadAdapter"',
    'sample invokeRaw "RuntimeEdit"',
    'sample invokeRaw "RuntimeSave"',
    'sample invokeRaw "RuntimeUndo"',
    'sample invokeRaw "SaveAdapter"',
    "sample invokeRaw method",
    'sample open "live"',
    'sample open "plugin"',
    'sample open "reflect"',
    "sample query ALTER",
    "sample query CREATE",
    ...Array(2).fill("sample query DELETE"),
    "sample query DROP",
    "sample query INSERT",
    "sample query REPLACE",
    ...Array(6).fill("sample query UPDATE"),
    "sample query select",
    "sample query statement",
  ]);
});
