import assert from "node:assert/strict";
import test from "node:test";
import { gradeReceipts } from "./grade-receipts.ts";

const grade = {
  commandId: "ticket",
  cardId: 7,
  deckId: 1,
  turn: "turn",
  rating: 4,
  elapsedMs: 500,
};
const saved = { id: 123, cardId: 7, rating: 4, step: 1 };
const reply = { grade, saved, sent: 15, received: 21 };

test("a grade sample includes the input path and isolates the owner round trip", () => {
  const local = gradeReceipts(true);
  local.record(reply);
  assert.deepEqual(local.measure(11), { dispatchToReceipt: 10, ownerRoundTrip: 6 });
  local.record(reply);
  assert.throws(() => local.measure(11), /repeated grade ticket/);

  const paired = gradeReceipts(false);
  paired.record({ ...reply, saved: { ...saved, operationId: "queued" } });
  assert.deepEqual(paired.measure(11), { dispatchToReceipt: 10, ownerRoundTrip: 6 });
});

test("a missing, stale or duplicate reply must fail the benchmark", () => {
  for (const replies of [
    [],
    [reply, reply],
    [{ ...reply, saved: null }],
    [{ ...reply, sent: 10 }],
    [{ ...reply, received: 14 }],
    [{ ...reply, saved: { ...saved, cardId: 8 } }],
    [{ ...reply, saved: { ...saved, rating: 1 } }],
  ]) {
    const local = gradeReceipts(true);
    for (const entry of replies) local.record(entry);
    assert.throws(() => local.measure(11), assert.AssertionError);
  }
  const paired = gradeReceipts(false);
  paired.record(reply);
  assert.throws(() => paired.measure(11), assert.AssertionError);
});
