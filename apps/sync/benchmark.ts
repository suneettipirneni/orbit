import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { openCollection } from "../../packages/anki-core/src/index.ts";

const dir = mkdtempSync(join(tmpdir(), "orbit-native-sync-bench-"));
const seed = join(dir, "seed.anki2");
const key = randomBytes(32).toString("hex");
const iterations = 1000;

function seedCollection() {
  using db = openCollection(seed, { create: true });
  const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Question", "Answer"];
  db.invoke("AddNote", { note, deckId: 1 });
  for (let i = 1; i < 500; i++) {
    const deck = db.invoke<{ name: string }>("NewDeck");
    deck.name = "Group " + i;
    db.invoke("AddDeck", deck);
  }
  db.query(`INSERT INTO notes WITH RECURSIVE series(i) AS
    (SELECT 1 UNION ALL SELECT i+1 FROM series WHERE i<99999)
    SELECT id+i,guid||i,mid,mod,usn,tags,'Question '||i||char(31)||'Answer',sfld,csum,flags,data FROM notes,series`);
  db.query(`INSERT INTO cards
    SELECT c.id+n.id-c.nid,n.id,did,ord,c.mod,c.usn,type,queue,due+n.id-c.nid,ivl,factor,reps,lapses,left,odue,odid,c.flags,c.data
    FROM cards c,notes n WHERE n.id!=c.nid`);
}

function sample(sync: boolean) {
  const file = join(dir, sync ? "on.anki2" : "off.anki2");
  copyFileSync(seed, file);
  using db = openCollection(file, { allowSnapshotReaders: true });
  if (sync) db.invoke("OrbitSync", { action: "enable", key });
  const timings: number[] = [];
  const undos: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const { cards } = db.invoke<{
      cards: { card: { id: string }; states: { current: object; good: object } }[];
    }>("GetQueuedCards", { fetchLimit: 1 });
    const { card, states } = cards[0];
    const start = performance.now();
    db.invoke("AnswerCard", {
      cardId: card.id,
      currentState: states.current,
      newState: states.good,
      rating: "GOOD",
      answeredAtMillis: String(Date.now()),
      millisecondsTaken: 1000,
    });
    const grade = performance.now();
    db.invoke("Undo");
    const undo = performance.now();
    timings.push(grade - start);
    undos.push(undo - grade);
  }
  assert.equal(db.query("SELECT count(*) FROM revlog")[0][0], 0);
  if (sync) assert.equal(db.query("SELECT count(*) FROM orbit_outbox")[0][0], iterations * 2);
  function stats(values: number[]) {
    values.sort((a, b) => a - b);
    return { p50: values[499], p95: values[949], p99: values[989] };
  }
  return { grade: stats(timings), undo: stats(undos) };
}
try {
  seedCollection();
  console.log({
    iterations,
    cards: 100000,
    decks: 500,
    unit: "ms",
    local: sample(false),
    offlineCapture: sample(true),
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
