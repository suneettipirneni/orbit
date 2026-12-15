import assert from "node:assert/strict";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import test, { type TestContext } from "node:test";
import { browserActions } from "../../../packages/collection/src/native/browser/actions.ts";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { describeConflict } from "../../../packages/study-sync/src/description.ts";
import { fixture, grade } from "./fixture.ts";

const art = { tone: "midnight", scene: "grid", symbol: "physics", lettering: "sans" } as const;
const signal = () => AbortSignal.timeout(5000);
async function setup(t: TestContext) {
  const { config, connect, startRelay, mac, phone } = fixture(t);
  config.url = (await startRelay()).url;
  function open(dir: string) {
    const peer = connect(dir);
    return {
      ...peer,
      ...libraryCommands(peer.db, dir),
      ...browserActions(peer.db),
      sync: () => peer.step(false, signal()),
    };
  }
  return { a: open(mac), b: open(phone), restart: () => open(phone) };
}

test("deck covers follow renames, merge by ID, rebase and clear without touching review history", async (t) => {
  const { a, b } = await setup(t);
  const { id } = a.createDeck({ name: "Science", art });
  await a.sync();
  await b.sync();
  assert.deepEqual(b.deckCovers(), [["Science", art]]);
  b.setDeckCover({ deckId: id, art: { ...art, tone: "lime" } });
  grade(b.db, "good");
  const steps = b.db.invoke("OrbitReviewSteps");
  a.setDeckCover({ deckId: 1, art });
  a.db.invoke("RenameDeck", { deckId: id, newName: "Physics" });
  await a.sync();
  await b.sync();
  await a.sync();
  for (const peer of [a, b]) {
    assert.deepEqual(Object.fromEntries(peer.deckCovers()), {
      Default: art,
      Physics: { ...art, tone: "lime" },
    });
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
  }
  assert.deepEqual(b.db.invoke("OrbitReviewSteps"), steps);

  b.setDeckCover({ deckId: id, art: null });
  a.setDeckCover({ deckId: id, art: { ...art, scene: "waves" } });
  await a.sync();
  assert.equal((await b.exchange(signal())).changes.at(-1)?.verdict, "rebased");
  for (const peer of [b, a]) {
    await peer.sync();
    assert.deepEqual(peer.deckCovers(), [["Default", art]]);
    assert.equal(peer.status().conflicts, 0);
  }
});

test("independent offline saved searches and flag labels merge after restart", async (t) => {
  const { a, b, restart } = await setup(t);
  const save = { action: "save", scope: "all" } as const;
  a.changeSavedSearch({ ...save, name: "Planets", query: "Jupiter" });
  b.changeSavedSearch({ ...save, name: '🌘 "Moon" / 今', query: "Moon" });
  setConfig(a.db, "flagLabels", { 1: "Refresh" }, true);
  setConfig(b.db, "flagLabels", { 2: "Repeat" }, true);
  b.db.close();
  const resumed = restart();
  await a.sync();
  const page = await resumed.exchange(signal());
  for (const change of page.changes) {
    assert.equal(change.verdict, "accepted");
    for (const secret of ["flagLabels", "Refresh", "savedFilters", "Moon", "Jupiter", "Planets"]) {
      assert(!Buffer.from(change.body, "hex").includes(secret));
    }
  }
  for (const peer of [resumed, a]) {
    await peer.sync();
    const library = peer.library();
    assert.deepEqual(library.flagLabels, { 1: "Refresh", 2: "Repeat" });
    assert.deepEqual(library.savedSearches.map((e) => e.name).sort(), [
      "Planets",
      '🌘 "Moon" / 今',
    ]);
    assert.equal(peer.status().pending, 0);
  }
});

test("a competing search rename is retained as one operation and can be restored offline", async (t) => {
  const { a, b } = await setup(t);
  const save = { action: "save", scope: "all" } as const;
  a.changeSavedSearch({ ...save, name: "Week", query: "is:new" });
  await a.sync();
  await b.sync();
  const [original] = a.library().savedSearches;
  a.changeSavedSearch({ ...save, name: "Week", query: "is:due", original });
  b.changeSavedSearch({ ...save, name: "Next", query: "is:review", original });
  assert.equal(b.status().pending, 1);
  await a.sync();
  const page = await b.exchange(signal());
  assert.equal(page.changes.at(-1)?.verdict, "conflict");
  for (const peer of [a, b]) {
    await peer.sync();
    assert.deepEqual(
      peer.library().savedSearches.map((s) => s.name),
      ["Week"],
    );
  }
  const [entry] = b.inspect(null).entries;
  assert.equal(describeConflict(entry).title, "Saved search rename");
  assert.equal(entry.fields.length, 2);
  assert.equal(entry.canRestore, true);
  b.resolve({ ...entry, choice: "restore" });
  const [renamed] = b.library().savedSearches;
  assert.equal(renamed.name, "Next");
  assert.match(renamed.query, /is:review/);
  for (const peer of [b, a]) {
    await peer.sync();
    assert.deepEqual(peer.library().savedSearches, [renamed]);
    assert.equal(peer.status().conflicts, 0);
  }
  a.changeSavedSearch({ action: "delete", original: renamed });
  await a.sync();
  await b.sync();
  assert.deepEqual(b.library().savedSearches, []);
});

test("one edited search sends a single bounded delta and keeps its name out of notifications", async (t) => {
  const { config, connect, startRelay, mac, phone } = fixture(t);
  const initial = Object.fromEntries(
    Array.from({ length: 2000 }, (_, i) => ["Topic " + i, "tag:chapter" + i]),
  );
  for (const dir of [mac, phone]) {
    using db = openCollection(join(dir, "collection.anki2"));
    setConfig(db, "savedFilters", initial, true);
  }
  config.url = (await startRelay()).url;
  const a = connect(mac),
    b = connect(phone);
  browserActions(a.db).changeSavedSearch({
    action: "save",
    scope: "all",
    name: "Topic 1000",
    query: "is:due",
    original: { name: "Topic 1000", query: initial["Topic 1000"] },
  });
  const { packets } = a.pending();
  assert.equal(packets.length, 1);
  assert(packets[0].body.length < 1024);
  await a.step(false, signal());
  const page = await b.step(false, signal());
  assert.deepEqual(page.keys, ["collection", "library"]);
  const list = libraryCommands(b.db, phone).library().savedSearches;
  assert.equal(list.length, 2000);
  assert.match(list.find((e) => e.name === "Topic 1000")!.query, /is:due/);
  assert.equal(list.find((e) => e.name === "Topic 1001")!.query, "tag:chapter1001");
});

test("a stale saved-search comparison cannot overwrite the latest edit", async (t) => {
  const { a, b } = await setup(t);
  const save = { action: "save", scope: "all", name: "Today" } as const;
  a.changeSavedSearch({ ...save, query: "is:new" });
  b.changeSavedSearch({ ...save, query: "is:due" });
  await a.sync();
  await b.sync();
  const [stale] = b.inspect(null).entries;
  a.changeSavedSearch({ ...save, query: "is:suspended", original: a.library().savedSearches[0] });
  await a.sync();
  await b.sync();
  assert.throws(() => b.resolve({ ...stale, choice: "restore" }));
  assert.match(b.library().savedSearches[0].query, /is:suspended/);
  const [fresh] = b.inspect(null).entries;
  b.resolve({ ...fresh, choice: "keep" });
  await b.sync();
  await a.sync();
  assert.equal(a.status().conflicts, 0);
  assert.deepEqual(a.library().savedSearches, b.library().savedSearches);
});
