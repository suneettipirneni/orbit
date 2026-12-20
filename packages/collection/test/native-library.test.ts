import { testCollection } from "./fixtures/collection.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { setConfig } from "../src/native/config.ts";
import { libraryCommands } from "../src/native/library.ts";

test("library exposes the active scheduler boundary after rollover preferences change", async (t) => {
  const { core } = await testCollection(t);
  const library = libraryCommands(core, "User 1");
  for (const rollover of [0, 4, 12, 23]) {
    const prefs = core.invoke<{ scheduling: { rollover: number } }>("GetPreferences");
    prefs.scheduling.rollover = rollover;
    core.invoke("SetPreferences", prefs);
    const nextDayAt = library.library().nextDayAt;
    const scheduler = core.invoke<{ nextDayAt: string }>("SchedTimingToday");
    assert.equal(nextDayAt, Number(scheduler.nextDayAt));
    assert.equal(new Date(nextDayAt * 1000).getHours(), rollover);
    assert.ok(nextDayAt > Date.now() / 1000);
  }
});

test("deck covers survive relaunch and moves, and reset independently", async (t) => {
  const collection = await testCollection(t);
  const art = { tone: "iris", scene: "city", symbol: "geology", lettering: "serif" } as const;
  {
    const { core } = collection;
    const library = libraryCommands(core, "User 1");
    const parent = library.createDeck({ name: "Science" });
    const child = library.createDeck({ name: "Science::Geology" });
    assert.deepEqual(library.deckCovers(), []);
    library.setDeckCover({ deckId: parent.id, art });
    library.setDeckCover({ deckId: child.id, art: { ...art, tone: "rose" } });
    library.createDeck({ name: "Study" });
    core.invoke("RenameDeck", { deckId: parent.id, newName: "Study::Earth" });
  }
  const core = collection.reopen();
  const library = libraryCommands(core, "User 1");
  const expected = [
    ["Study::Earth", art],
    ["Study::Earth::Geology", { ...art, tone: "rose" }],
  ];
  assert.deepEqual(library.library().deckCovers, expected);
  assert.deepEqual(library.deckCovers(), expected);
  const child = library.library().decks.find((d) => d.name === "Geology")!;
  library.setDeckCover({ deckId: child.id, art: null });
  assert.deepEqual(library.deckCovers(), [["Study::Earth", art]]);
  assert.throws(() => library.setDeckCover({ deckId: 123, art }));
});

test("creating a deck with a cover keeps a single Add Deck undo step", async (t) => {
  const { core } = await testCollection(t);
  const art = { tone: "rose", scene: "pulse", symbol: "neurology", lettering: "sans" } as const;
  const library = libraryCommands(core, "User 1");
  const name = "Neurology";
  assert.throws(() => library.createDeck({ name, art: { ...art, scene: "invalid" } as never }));
  const { id } = library.createDeck({ name, art });
  assert.deepEqual(library.deckCovers(), [[name, art]]);
  assert.throws(() => library.createDeck({ name, art: { ...art, symbol: "genetics" } }));
  core.invoke("Undo");
  assert.ok(!library.library().decks.some((deck) => deck.id === id));
  assert.deepEqual(library.deckCovers(), []);
  core.invoke("Redo");
  assert.deepEqual(library.library().deckCovers, [[name, art]]);
  library.createDeck({ name: "Neurology::Pathology" });
  assert.deepEqual(library.deckCovers(), [[name, art]]);
});

test("earlier covers keep their scenery and color without the character", async (t) => {
  const { core } = await testCollection(t);
  const library = libraryCommands(core, "User 1");
  const { id } = library.createDeck({ name: "Geography" });
  setConfig(core, "orbitDeckCovers", {
    [id]: { tone: "indigo", scene: "forest", sky: "sun", face: "smile" },
  });
  assert.deepEqual(library.deckCovers(), [
    ["Geography", { tone: "indigo", scene: "forest", symbol: "none", lettering: "hidden" }],
  ]);
});

test("local review totals ignore manual scheduling and reject overlapping days", async (t) => {
  const { core } = await testCollection(t);
  core.query(
    "INSERT INTO revlog (id,cid,usn,ease,ivl,lastIvl,factor,time,type) VALUES (10,1,0,0,1,1,0,900,4)",
  );
  const days = (boundaries: number[]) =>
    core.invoke("OrbitSync", { action: "reviewDays", boundaries });
  assert.deepEqual(days([10, 20]), [{ ratings: [0, 0, 0, 0], milliseconds: 0 }]);
  for (const invalid of [[], [10], [10, 10], [10, 20, 15]]) {
    assert.throws(() => days(invalid));
  }
});
