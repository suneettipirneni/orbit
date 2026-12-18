// Compare direct native commands with the pinned unmodified Anki wheel.
// Queue lookup, building the answer and checking results are outside both
// timers. Each bridge still pays its own serialization and dispatch costs.
//
//     one closed FSRS seed
//        |-- Python wheel    grade -> check -> undo -> check
//        |-- Node local      grade -> check -> undo -> check
//        +-- Node offline    grade -> check -> undo -> check + 2 packets
//
// Fix the tap time so a difference in review IDs cannot hide behind
// clock tolerance. Each undo returns us to exactly the same starting card.
import assert from "node:assert/strict";
import { join } from "node:path";
import { openCollection, type CoreCollection } from "../../../../packages/anki-core/src/index.ts";
import { runStockAnki } from "../stock-anki.ts";
import { queries, snapshot, type Cycle } from "./comparison.ts";

type Timings = { grade: number[]; undo: number[] };
type Reference = Timings & { cycle: Cycle; version: string };

export function reference(path: string, stamp: number, iterations: number): Reference {
  return JSON.parse(
    runStockAnki(join(import.meta.dirname, "stock.py"), [path], {
      scenario: "fsrs",
      stamp,
      elapsed: 1280,
      queries,
      iterations,
    }),
  );
}

export function summarize(timings: Timings, count: number) {
  function distribution(samples: number[]) {
    assert.equal(samples.length, count);
    assert(samples.every((ms) => Number.isFinite(ms) && ms >= 0));
    const ordered = samples.toSorted((a, b) => a - b);
    const value = (p: number) => Number(ordered[Math.ceil((count * p) / 100) - 1].toFixed(4));
    return { p50: value(50), p95: value(95), p99: value(99) };
  }
  return { grade: distribution(timings.grade), undo: distribution(timings.undo) };
}

function queuedAnswer(db: CoreCollection, stamp: number) {
  const { cards } = db.invoke<{
    cards: { card: { id: string }; states: { current: object; easy: object } }[];
  }>("GetQueuedCards", { fetchLimit: 1 });
  const { card, states } = cards[0];
  return {
    cardId: card.id,
    currentState: states.current,
    newState: states.easy,
    rating: "EASY",
    answeredAtMillis: String(stamp),
    millisecondsTaken: 1280,
  };
}

export function measureNode(
  path: string,
  stamp: number,
  iterations: number,
  expected: Cycle,
  key?: string,
) {
  using db = openCollection(path);
  if (key) db.invoke("OrbitSync", { action: "enable", key });
  const timings: Timings = { grade: [], undo: [] };
  // Both paths perform one untimed warmup. Leave the offline queue in
  // place throughout so the final sample includes a long pending history.
  for (let i = 0; i <= iterations; i++) {
    const answer = queuedAnswer(db, stamp);
    const start = performance.now();
    db.invoke("AnswerCard", answer);
    const grade = performance.now() - start;
    assert.deepEqual(snapshot(db), expected[0], "grade cycle " + i);
    const undoStart = performance.now();
    db.invoke("Undo");
    const undo = performance.now() - undoStart;
    assert.deepEqual(snapshot(db), expected[1], "undo cycle " + i);
    if (i > 0) {
      timings.grade.push(grade);
      timings.undo.push(undo);
    }
  }
  if (key)
    assert.deepEqual(db.query("SELECT count(*) FROM orbit_outbox"), [[2 * (iterations + 1)]]);
  return summarize(timings, iterations);
}
