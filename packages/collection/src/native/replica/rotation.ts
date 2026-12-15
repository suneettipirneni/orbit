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
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCollection } from "@orbit/anki-core";
import { checkRecoveryProfile } from "./recovery.ts";

interface Receipt {
  cursor: number;
  checkpoint: string;
}
export interface RotationSource {
  key: string;
  collection: Receipt;
  media: Receipt;
}

function match(stream: string, expected: Receipt, cursor: unknown, digest: unknown) {
  if (cursor !== expected.cursor || digest !== expected.checkpoint)
    throw Error("The " + stream + " history does not match the paused relay.");
}

// Check the copied database before opening it with the native scheduler.
// In particular, a migration must not manufacture a missing receipt.
export function checkRotationCopy(path: string, rotation: RotationSource) {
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
export function clearHistory(path: string) {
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

export function restoreMembership(path: string) {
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
  if (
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

// An owner may accidentally reopen Orbit while large attachments are
// being encrypted. Read data_version twice on the *same* connection so
// a commit to the WAL is visible even when the main file did not change.
// The inode check catches a database replaced at its original path.
function observe(path: string) {
  const file = lstatSync(path, { bigint: true });
  if (!file.isFile()) throw Error("Expected a regular journal database.");
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    const version = () => db.prepare("PRAGMA data_version").get()?.data_version;
    const before = version();
    return {
      [Symbol.dispose]() {
        db.close();
      },
      verify() {
        const after = lstatSync(path, { bigint: true });
        if (
          file.ino !== after.ino ||
          file.dev !== after.dev ||
          before === undefined ||
          before !== version()
        )
          throw Error("The source profile changed during rotation. Close Orbit and retry.");
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export async function withClosedReplica<T>(
  profile: string,
  stage: (verify: () => void) => Promise<T>,
) {
  using collection = observe(join(profile, "collection.anki2"));
  using media = observe(join(profile, "orbit-media", "state.sqlite"));
  return await stage(() => {
    collection.verify();
    media.verify();
  });
}
