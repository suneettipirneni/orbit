import assert from "node:assert/strict";
import type { Commands } from "@orbit/contracts";

type Grade = Commands["schedulerGrade"];
type Receipt = {
  grade: Grade["input"];
  saved: Grade["output"];
  sent: number;
  received: number;
};

// Both timestamps come from the test host. Subtracting the browser's
// performance.now() from a worker timestamp would mix clock origins.
//
//   dispatch  -> Chrome keydown -> local HTTP handler -> send to owner
//      |                                                    |
//      |                                       SQLite commits grade
//      |                                                    |
//      +---------------- upper bound ------------------> receipt
//                                                           |
//                                           prepare next card, animate
//
// The benchmark advances one card at a time. Reject missing, duplicate
// or unrelated replies instead of silently dropping them from the tail.
export function gradeReceipts(local: boolean) {
  const seen = new Set<string>();
  const replies: Receipt[] = [];
  return {
    record(receipt: Receipt) {
      replies.push(receipt);
    },
    measure(dispatch: number) {
      assert.equal(replies.length, 1, "Expected one owner reply per keypress");
      const { grade, saved, sent, received } = replies.pop()!;
      assert(sent >= dispatch && received >= sent);
      assert(grade.commandId && !seen.has(grade.commandId), "Missing or repeated grade ticket");
      seen.add(grade.commandId);
      assert(saved, "No local grade receipt");
      assert.equal(saved.cardId, grade.cardId);
      assert.equal(saved.rating, 4);
      assert.equal(grade.rating, saved.rating);
      assert.equal(!!saved.operationId, !local);
      return { dispatchToReceipt: received - dispatch, ownerRoundTrip: received - sent };
    },
  };
}
