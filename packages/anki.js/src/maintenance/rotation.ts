// A fresh generation starts at zero. Only the confirmed study data can
// cross that boundary. Reusing an old proposal would refer to packet IDs
// that the new relay has never seen.
//
//   paused relay      journal on trusted device       new seed
//   position + hash = applied position + hash   ->    current rows
//                     queue must be empty             empty history
//
// All collection writes below target a disposable SQLite backup. The
// device keeps its old receipts and encrypted conflict history for audit.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCollection } from "../index.ts";
import { checkRecoveryProfile } from "./recovery.ts";

interface Receipt {
  /** Position in the ordered change stream. */
  cursor: number;
  /** Progress saved for a later resume. */
  checkpoint: string;
}
export interface RotationSource {
  /** Stable key used to match this entry across updates. */
  key: string;
  /** Collection associated with this operation. */
  collection: Receipt;
  /** Media resources associated with the collection. */
  media: Receipt;
}

function match(stream: string, expected: Receipt, cursor: unknown, digest: unknown) {
  if (cursor !== expected.cursor || digest !== expected.checkpoint)
    throw Error("The " + stream + " history does not match the paused relay.");
}

// Check the copied database before opening it with the native scheduler.
// In particular, a migration must not manufacture a missing receipt.
function checkRotationCopy(path: string, rotation: RotationSource) {
  {
    using copy = new DatabaseSync(path, { readOnly: true, allowExtension: false });
    copy.exec("PRAGMA trusted_schema=OFF");
    const row = copy
      .prepare(`SELECT s.cursor,lower(hex(c.digest)) AS digest FROM orbit_stream s
      JOIN orbit_checkpoint c ON s.cursor=c.cursor WHERE s.singleton=1 AND c.singleton=1`)
      .get();
    match("collection", rotation.collection, row?.cursor, row?.digest);
    if (
      copy
        .prepare(`SELECT 1 FROM orbit_media_jobs UNION ALL SELECT 1 FROM orbit_fragments
      UNION ALL SELECT 1 FROM orbit_proposals UNION ALL SELECT 1 FROM orbit_shadow LIMIT 1`)
        .get()
    )
      throw Error("Finish pending edits, imports and attachments before rotation.");
  }
  using db = openCollection(path);
  const status = db.invoke<{ pending: number; conflicts: number }>("OrbitSync", {
    action: "enable",
    key: rotation.key,
  });
  if (status.pending || status.conflicts)
    throw Error("Finish pending changes and resolve conflicts before rotation.");
}

// Drop only private history from the scratch copy. Preserve portable
// study sets, including deleted sets and references to missing cards.
// Temporarily rename these two tables so native enrollment sees an
// unlinked database. Restore them before any capture triggers are active.
function clearHistory(path: string) {
  using db = openCollection(path);
  db.query("ALTER TABLE orbit_sets RENAME TO rotation_sets");
  db.query("ALTER TABLE orbit_set_cards RENAME TO rotation_members");
  const history = db.query(
    "SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'orbit_*'",
  );
  for (const [name] of history) {
    if (typeof name !== "string" || !/^orbit_[a-z0-9_]+$/.test(name))
      throw Error("Unknown replica table.");
    db.query('DROP TABLE "' + name + '"');
  }
}

function restoreMembership(path: string) {
  using db = openCollection(path);
  db.query(
    "INSERT INTO orbit_sets(id,name,deleted_at) SELECT id,name,deleted_at FROM rotation_sets",
  );
  db.query(
    "INSERT INTO orbit_set_cards(set_id,guid,ord,included) SELECT set_id,guid,ord,included FROM rotation_members",
  );
  db.query("DROP TABLE rotation_sets");
  db.query("DROP TABLE rotation_members");
}

// The journal can be caught up while a file on disk changed since the
// last scan. Return the expected hashes so the publisher checks the exact
// bytes it encrypts, including additions and deletions.
export function confirmedMedia(profile: string, source: RotationSource) {
  checkRecoveryProfile(profile, source.key);
  using db = new DatabaseSync(join(profile, "orbit-media", "state.sqlite"), {
    readOnly: true,
    allowExtension: false,
  });
  db.exec("PRAGMA trusted_schema=OFF; BEGIN");
  const row = db
    .prepare(`SELECT s.cursor,lower(hex(c.digest)) AS digest FROM stream s
    JOIN orbit_checkpoint c ON s.cursor=c.cursor WHERE s.singleton=1 AND c.singleton=1`)
    .get();
  match("attachment", source.media, row?.cursor, row?.digest);
  // Older journals have no archive queue. Once present, let its downloads
  // finish while the current generation still serves the encrypted chunks.
  const hasArchives = db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='archived_seed'")
    .get();
  if (
    (hasArchives && db.prepare("SELECT 1 FROM archived_seed LIMIT 1").get()) ||
    db
      .prepare(`SELECT 1 FROM outbox UNION ALL SELECT 1 FROM partial UNION ALL SELECT 1 FROM initial
    UNION ALL SELECT 1 FROM install UNION ALL SELECT 1 FROM conflicts
    UNION ALL SELECT 1 FROM files WHERE local<>confirmed LIMIT 1`)
      .get()
  )
    throw Error("Finish attachment transfers and resolve media conflicts before rotation.");
  return new Map(
    db
      .prepare("SELECT name,confirmed FROM files WHERE confirmed<>''")
      .all()
      .map((r) => [String(r.name), String(r.confirmed)]),
  );
}

// The caller has already taken an independent, schema-checked SQLite
// snapshot. Keep the order of these steps private. Dropping the receipts
// before checking them would let a stale copy pass as a fresh collection.
export function reseedRotationCopy(
  scratch: string,
  rotation: RotationSource,
  initialize: () => void,
) {
  checkRotationCopy(scratch, rotation);
  clearHistory(scratch);
  initialize();
  restoreMembership(scratch);
}
