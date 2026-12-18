import assert from "node:assert/strict";
import test from "node:test";
import { updateMembership } from "../src/shelf.ts";

const first = { note_guid: "a", card_ord: 0 };
const second = { ...first, card_ord: 1 };
function owner(local: object | null) {
  const edits: unknown[] = [];
  return {
    edits,
    async localMembership(name: string) {
      assert.equal(name, "Study");
      return JSON.stringify(local);
    },
    async editMembership(request: string) {
      edits.push(JSON.parse(request));
    },
  };
}

test("local membership preserves ordering and checks the exact prior list on replace", async () => {
  const empty = owner({});
  const duplicate = { ...first, suspended: true };
  await updateMembership(empty, " Study ", [first, duplicate, second], false);
  await updateMembership(empty, "Study", [first], true);
  await updateMembership(empty, "Study", [], false);
  assert.deepEqual(empty.edits, [{ op: "replace", name: "Study", refs: [first, second] }]);
  const before = [second, first];
  const saved = owner({ before });
  await updateMembership(saved, "Study", [first], false);
  await updateMembership(saved, "Study", [first], true);
  await updateMembership(saved, "Study", [], true);
  assert.deepEqual(saved.edits, [
    { op: "replace", name: "Study", before, refs: before },
    { op: "replace", name: "Study", before, refs: [second] },
    { op: "replace", name: "Study", before },
  ]);
});

test("paired sets issue deltas by stable ID and never delete by name", async () => {
  const paired = owner(null);
  await updateMembership(paired, "Study", [first], false);
  await updateMembership(paired, "Study", [second, second], false, "id");
  await updateMembership(paired, "Study", [first], true, "id");
  await updateMembership(paired, "Study", [], true, "id");
  await assert.rejects(updateMembership(paired, "Study", [], true), /no longer exists/);
  assert.deepEqual(paired.edits, [
    { op: "create", name: "Study", refs: [first] },
    { op: "add", name: "Study", refs: [second], id: "id" },
    { op: "remove", name: "Study", refs: [first], id: "id" },
    { op: "delete", name: "Study", refs: [], id: "id" },
  ]);
});

test("blank, reserved and oversized set names never reach storage", async () => {
  const local = owner({});
  for (const title of [" ", " Unsuspended today ", "a".repeat(181)])
    await assert.rejects(updateMembership(local, title, [first], false), /different name/);
  assert.deepEqual(local.edits, []);
});
