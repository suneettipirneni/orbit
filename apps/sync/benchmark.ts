import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as yieldToOwner } from "node:timers/promises";
import assert from "node:assert/strict";
import { studyScheduler } from "../../packages/anki-renderer/src/node/study/index.ts";
import { openCollection, openMediaJournal } from "../../packages/anki-core/src/index.ts";

const dir = mkdtempSync(join(tmpdir(), "orbit-native-sync-bench-"));
const seed = join(dir, "seed.anki2");
const key = randomBytes(32).toString("hex");
const iterations = 1000;
const attachments = 4096;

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

async function sample(mode: "local" | "offline" | "media" | "description") {
  const sync = mode !== "local";
  const file = join(dir, mode + ".anki2");
  copyFileSync(seed, file);
  using db = openCollection(file, { allowSnapshotReaders: true });
  // Seed before enabling capture so the measurement counts just reviews.
  // The trigger and shadow still see the full row on every offline grade.
  if (mode === "description") {
    const deck = db.invoke<{ normal: { description: string } }>("GetDeck", { did: 1 });
    deck.normal.description = "Offline astronomy notes. ".repeat(4000);
    db.invoke("UpdateDeck", deck);
  }
  if (sync) db.invoke("OrbitSync", { action: "enable", key, observeLocal: true });
  // Include the command boundary used by the desktop and browser owner.
  // Both the grade and its inverse must leave a fresh notification.
  function takeLocalChanges() {
    return db.invoke<string[]>("OrbitSync", { action: "takeLocalChanges" });
  }
  // Stage a backlog on the independent native worker. Count the actions
  // that actually overlap it, so a fast scan cannot masquerade as load.
  const scan = mode === "media" ? openMediaJournal(db.mediaDirectory, key) : null;
  if (scan) {
    const bytes = randomBytes(8192);
    for (let i = 0; i < attachments; i++) {
      writeFileSync(join(db.mediaDirectory, i + ".bin"), bytes);
    }
  }
  const startScan = performance.now();
  let scanned = false;
  let overlapping = 0;
  const staging = scan?.("pending").then(() => {
    scanned = true;
    return performance.now() - startScan;
  });
  const scheduler = studyScheduler(db);
  const timings: number[] = [];
  const undos: number[] = [];
  for (let i = 0; i < iterations; i++) {
    // The card and its ticket exist before the person taps Good.
    // Include the owner's second queue check, timestamp selection,
    // native commit, command receipt and undo eligibility in the timer.
    const card = scheduler.schedulerQueue({ deckId: 1 });
    assert(card);
    const commandId = randomBytes(16).toString("hex");
    if (scan && !scanned) overlapping++;
    const start = performance.now();
    const entry = scheduler.schedulerGrade({
      commandId,
      deckId: 1,
      cardId: card.cardId,
      turn: card.turn,
      rating: 3,
      elapsedMs: 1000,
    });
    const saved = sync && takeLocalChanges();
    const grade = performance.now();
    assert(entry);
    scheduler.schedulerUndo({ entry });
    const reversed = sync && takeLocalChanges();
    const undo = performance.now();
    if (saved && reversed) {
      assert(saved.includes("cards:[" + card.cardId + "]"));
      assert(reversed.includes("cards:[" + card.cardId + "]"));
    }
    timings.push(grade - start);
    undos.push(undo - grade);
    await yieldToOwner();
  }
  assert.equal(db.query("SELECT count(*) FROM revlog")[0][0], 0);
  if (sync) {
    assert.equal(db.query("SELECT count(*) FROM orbit_outbox")[0][0], iterations * 2);
    // Undo removes the review from the visible log. We should still
    // be able to identify every original command in the offline queue.
    assert.equal(
      db.query(
        "SELECT count(DISTINCT op) FROM orbit_grade_commands JOIN orbit_outbox ON id=op",
      )[0][0],
      iterations,
    );
  }
  function stats(values: number[]) {
    values.sort((a, b) => a - b);
    return { p50: values[499], p95: values[949], p99: values[989] };
  }
  const result = { grade: stats(timings), undo: stats(undos) };
  if (mode === "description") {
    const [[maxBodyBytes]] = db.query("SELECT max(octet_length(body)) FROM orbit_outbox");
    return { ...result, maxBodyBytes };
  }
  if (!scan) return result;
  const stageMs = await staging;
  assert.equal((await scan<{ pending: number }>("status")).pending, attachments);
  return { ...result, files: attachments, stageMs, overlapping };
}
try {
  seedCollection();
  console.log({
    iterations,
    cards: 100000,
    decks: 500,
    unit: "ms",
    local: await sample("local"),
    offlineCapture: await sample("offline"),
    duringMediaCapture: await sample("media"),
    offlineWith100KBDescription: await sample("description"),
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
