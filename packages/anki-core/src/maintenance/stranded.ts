// A closed replica can be ahead of its last confirmed state. Its shadow
// rows remember what the user saw before editing, which may differ from
// the new snapshot. Never graft those shadows onto a different history.
//
//    stranded copy       staged collection        relay
//    encrypted outbox -> borrow pending()  ------> order + decide
//                        roll back loan              |
//                        apply as remote <-----------+
//                        record original IDs
//
// Only a disposable SQLite backup is attached. No source profile file
// can be touched by an apply transaction or a failed recovery attempt.
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { CoreCollection } from "../index.ts";

// The relay only sees the newer snapshot checkpoint during recovery.
// Rebuild the old local receipt before using its rows to establish ancestry.
// A completed import records both the last fragment ID and the operation
// ID at one cursor. Match the ordering in native/src/checkpoint.rs.
function verifyReceipt(copy: string) {
  using db = new DatabaseSync(copy, { readOnly: true, allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  const receipt = db
    .prepare("SELECT cursor,lower(hex(digest)) AS digest FROM orbit_checkpoint WHERE singleton=1")
    .get();
  const ids = db.prepare(
    "SELECT cursor,group_concat(id,'' ORDER BY id) AS ids FROM orbit_received GROUP BY cursor ORDER BY cursor",
  );
  let digest: Buffer = Buffer.alloc(32);
  let cursor = 0;
  for (const row of ids.iterate()) {
    cursor++;
    if (
      row.cursor !== cursor ||
      typeof row.ids !== "string" ||
      !/^(?:[0-9a-f]{24}){1,2}$/.test(row.ids)
    )
      throw Error("Incomplete local sync receipts.");
    digest = createHash("sha256").update(digest).update(row.ids).digest();
  }
  if (receipt?.cursor !== cursor || receipt.digest !== digest.toString("hex"))
    throw Error("Damaged local sync checkpoint.");
}

export function recoveryQueue(db: CoreCollection, copy: string) {
  verifyReceipt(copy);
  db.query("ATTACH DATABASE ? AS stranded", [copy]);
  // Check both directions. A lost receipt, a fork at the same height,
  // or a missing logical ID on a final fragment must stop all uploads.
  const [[valid]] = db.query(`SELECT EXISTS(
    SELECT 1 FROM stranded.orbit_stream s JOIN main.orbit_stream m ON s.identity=m.identity
    JOIN stranded.orbit_checkpoint c ON c.cursor=s.cursor
    WHERE s.cursor<=m.cursor AND s.cursor>=0
      AND NOT EXISTS (SELECT id,cursor FROM stranded.orbit_received
                      EXCEPT SELECT id,cursor FROM main.orbit_received WHERE cursor<=s.cursor)
      AND NOT EXISTS (SELECT id,cursor FROM main.orbit_received WHERE cursor<=s.cursor
                      EXCEPT SELECT id,cursor FROM stranded.orbit_received)
  )`);
  if (valid !== 1) throw Error("The original collection and snapshot have different histories.");

  // Remember only IDs here. A single encrypted import can exceed the
  // transport limit many times over. Keep its bytes inside SQLite.
  db.query("CREATE TEMP TABLE recovery_queue(seq INTEGER PRIMARY KEY,id TEXT UNIQUE NOT NULL)");
  db.query("INSERT INTO recovery_queue SELECT seq,id FROM stranded.orbit_outbox");
  function next() {
    for (;;) {
      const row = db.query(`SELECT seq,EXISTS(SELECT 1 FROM main.orbit_received r WHERE r.id=q.id)
        FROM recovery_queue q ORDER BY seq LIMIT 1`)[0];
      if (!row || !row[1]) return row?.[0];
      // The snapshot or a later replay page already includes this
      // decision. Even a conflict is final and must not be resubmitted.
      db.query("DELETE FROM recovery_queue WHERE seq=?", [row[0]]);
    }
  }

  function borrow<T extends { packets: unknown[] }>(read: () => T) {
    const first = next();
    if (first === undefined) return read();
    db.query("SAVEPOINT recovery_page");
    try {
      // Let the native reader enforce byte limits, compute fragment
      // offsets from the staged journal and authenticate each part.
      // The page itself can outlive the temporary row. No network await
      // occurs until after rollback, so apply sees no provisional edits.
      db.query(
        `INSERT INTO main.orbit_outbox(id,body,queued_at)
        SELECT id,body,queued_at FROM stranded.orbit_outbox WHERE seq=?`,
        [first],
      );
      const page = read();
      if (page.packets.length !== 1) throw Error("Missing recovery packet.");
      return page;
    } finally {
      db.query("ROLLBACK TO recovery_page");
      db.query("RELEASE recovery_page");
    }
  }

  function finish() {
    if (next() !== undefined) throw Error("Unconfirmed recovery work remains.");
    // These records belong to local actions rather than the ordered log.
    // Preserve retry tickets and attachment descriptors with their packs.
    for (const table of [
      "orbit_grade_commands",
      "orbit_edit_commands",
      "orbit_set_imports",
      "orbit_media_jobs",
    ]) {
      db.query(
        `INSERT INTO main.${table} SELECT * FROM stranded.${table} EXCEPT SELECT * FROM main.${table}`,
      );
    }
    db.query("DETACH DATABASE stranded");
  }
  return { borrow, finish, hasWork: () => next() !== undefined };
}
