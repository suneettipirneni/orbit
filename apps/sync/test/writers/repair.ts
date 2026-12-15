import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { openCollection } from "../../../../packages/anki-core/src/index.ts";
import { grade, type fixture } from "../fixture.ts";

// Model an imported collection created with a bad system clock. Make
// these rows BEFORE installing the connection-local sync hooks. They
// are the common starting point for both devices, not pending edits.
export function damagedSeed({ mac, phone }: ReturnType<typeof fixture>) {
  const path = join(mac, "collection.anki2");
  const future = Date.now() + 7 * 86400_000;
  {
    using db = openCollection(path);
    grade(db, "easy");
    const [[cid, nid]] = db.query("SELECT id,nid FROM cards WHERE reps=1");
    db.query("UPDATE notes SET id=? WHERE id=?", [future, nid]);
    db.query("UPDATE cards SET id=?, nid=? WHERE id=?", [future + 1, future, cid]);
    db.query("UPDATE revlog SET id=?, cid=? WHERE cid=?", [future + 2, future + 1, cid]);
  }
  copyFileSync(path, join(phone, "collection.anki2"));
  return future;
}

export function checkRepair(db: ReturnType<typeof openCollection>, future: number) {
  // Checking totals alone misses a card that points to the deleted
  // note ID or a review that still points to the original card.
  const rows = db.query(
    "SELECT n.id,c.id,r.id,r.ease,c.reps FROM revlog r JOIN cards c ON c.id=r.cid JOIN notes n ON n.id=c.nid",
  );
  assert.equal(rows.length, 1);
  assert(rows[0].slice(0, 3).every((id) => Number(id) < future));
  assert.deepEqual(rows[0].slice(3), [4, 1]);
}
