import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { DatabaseSync } from "node:sqlite";
import type { CardRef, CardChange } from "@orbit/contracts";

export type TimelineEvent = CardRef & CardChange;
export type StoredChange = Omit<CardChange, "before" | "after"> & { payload: string | Uint8Array };

// Keep the two endpoints together so the compressor can reuse unchanged text.
// A text payload is plain JSON. A blob is a self-contained raw DEFLATE stream.
// No event depends on another event remaining in the retention window.
function pack(pair: string) {
  const bytes = Buffer.byteLength(pair);
  if (bytes < 96) return pair;
  const compressed = deflateRawSync(pair, { level: 1 });
  return compressed.length < bytes ? compressed : pair;
}
export function unpack(pair: StoredChange["payload"]): [string, string] {
  return JSON.parse(typeof pair === "string" ? pair : inflateRawSync(pair).toString());
}

function transaction(db: DatabaseSync, work: () => void) {
  db.exec("BEGIN IMMEDIATE");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function write(db: DatabaseSync, rows: Iterable<TimelineEvent>, step: number | null) {
  const diff = db.prepare("INSERT INTO timeline_diffs(field,payload,origin) VALUES(?,?,?)");
  const undo = db.prepare("INSERT INTO timeline_undo(step,diff) VALUES(?,?)");
  const event = db.prepare("INSERT INTO timeline(time,guid,ord,diff,manual) VALUES(?,?,?,?,?)");
  // Bound the lookup to one action, including when migrating older journals.
  const shared = new Map<string, number | bigint>();
  let time: number | undefined;
  for (const row of rows) {
    if (row.time !== time) {
      shared.clear();
      time = row.time;
    }
    const key = JSON.stringify([row.field, row.origin, row.before, row.after]);
    let id = shared.get(key);
    if (id === undefined) {
      const payload = pack(JSON.stringify([row.before, row.after]));
      id = diff.run(row.field, payload, row.origin).lastInsertRowid;
      if (step !== null) undo.run(step, id);
      shared.set(key, id);
    }
    const manual =
      row.origin === "Browser" &&
      row.field === "State" &&
      row.before === "Suspended" &&
      row.after !== "Suspended";
    event.run(time, row.note_guid, row.card_ord, id, Number(manual));
  }
}

export function appendEvents(db: DatabaseSync, events: TimelineEvent[], step: number | null) {
  transaction(db, () => write(db, events, step));
}

export function prepareTimeline(db: DatabaseSync) {
  const legacy = db.prepare("SELECT 1 FROM pragma_table_info('timeline') WHERE name='prior'").get();
  const activity = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='activity'")
    .get();
  transaction(db, () => {
    if (legacy)
      db.exec("ALTER TABLE timeline RENAME TO old_timeline; DROP INDEX IF EXISTS timeline_step;");
    db.exec(`CREATE TABLE IF NOT EXISTS timeline_diffs(
      id INTEGER PRIMARY KEY, field TEXT NOT NULL, payload BLOB NOT NULL, origin TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS timeline(
        seq INTEGER PRIMARY KEY, time INTEGER NOT NULL, guid TEXT NOT NULL, ord INTEGER NOT NULL,
        diff INTEGER NOT NULL REFERENCES timeline_diffs(id), manual INTEGER NOT NULL);
      CREATE VIEW IF NOT EXISTS timeline_log AS
        SELECT seq,time,guid,ord,diff,field,payload,origin FROM timeline
        JOIN timeline_diffs ON diff=timeline_diffs.id;
      CREATE TEMP TABLE IF NOT EXISTS timeline_undo(step INTEGER NOT NULL,diff INTEGER PRIMARY KEY);
      CREATE INDEX IF NOT EXISTS temp.timeline_step ON timeline_undo(step);
      CREATE TEMP TRIGGER IF NOT EXISTS undo_cleanup AFTER DELETE ON main.timeline_diffs
        BEGIN DELETE FROM timeline_undo WHERE diff=old.id; END;`);
    // Undo counters belong to the open collection session. Import only the durable data.
    function migrate(table: "old_timeline" | "activity", values: string) {
      const rows = db
        .prepare(`SELECT time,guid AS note_guid,ord AS card_ord,${values} FROM ${table}
        ORDER BY time,rowid`)
        .iterate() as unknown as Iterable<TimelineEvent>;
      write(db, rows, null);
      db.exec("DROP TABLE " + table);
    }
    if (legacy) migrate("old_timeline", "field,prior AS before,current AS after,origin");
    if (activity)
      migrate(
        "activity",
        "'State' AS field,'Suspended' AS before,'Active' AS after,'Browser' AS origin",
      );
    db.exec(`CREATE INDEX IF NOT EXISTS timeline_time ON timeline(time);
      CREATE INDEX IF NOT EXISTS timeline_item ON timeline(guid,ord,time);
      CREATE INDEX IF NOT EXISTS timeline_diff ON timeline(diff);
      CREATE TRIGGER IF NOT EXISTS timeline_cleanup AFTER DELETE ON timeline
        WHEN NOT EXISTS(SELECT 1 FROM timeline WHERE diff=old.diff)
        BEGIN DELETE FROM timeline_diffs WHERE id=old.diff; END;`);
  });
  if (legacy || activity) {
    // Reclaim pages from the original journal after the migration has committed.
    // If there isn't room for a temporary copy, SQLite reuses free pages on write.
    try {
      db.exec("VACUUM");
    } catch {
      // Compaction is optional. The migrated data is already durable.
    }
  }
}
