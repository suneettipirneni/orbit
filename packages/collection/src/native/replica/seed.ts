// Treat the user's collection as the source of a new copy. SQLite can
// keep committed rows outside the main file while it is open. A database
// backup reads a consistent view. Copying only the main file could miss
// recent reviews. Check the resulting schema before publishing anything,
// since pairing makes the starting state available to every new device.

import { lstat } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { openCollection } from "@orbit/anki-core";
import { snapshotAnkiDatabase } from "@orbit/anki-renderer/node/snapshot";
import { readStudySeed } from "../study-set-storage.ts";
import { reseedRotationCopy, type RotationSource } from "@orbit/anki-core/maintenance";

export const collectionTables = new Set([
  "col",
  "notes",
  "cards",
  "revlog",
  "graves",
  "config",
  "deck_config",
  "fields",
  "templates",
  "notetypes",
  "decks",
  "tags",
]);

// Only open the source through the read-only SQLite backup API. Reject
// unknown tables rather than copying another replica's pending overlays,
// extension data or any locally stored credentials to paired devices.
export async function snapshotSource(source: string, scratch: string, rotation?: RotationSource) {
  if (!(await lstat(source)).isFile()) throw Error("Choose a regular collection file.");
  await snapshotAnkiDatabase(source, scratch);
  checkSnapshotSchema(scratch, Boolean(rotation));
}

export function checkSnapshotSchema(scratch: string, paired: boolean) {
  using db = new DatabaseSync(scratch, { readOnly: true, allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  if (db.prepare("SELECT ver FROM col").get()?.ver !== 18)
    throw Error("Pairing requires a schema-18 collection.");
  const objects = db
    .prepare(
      "SELECT type,name FROM sqlite_schema WHERE type != 'index' AND name NOT GLOB 'sqlite_*'",
    )
    .all();
  // Only a known paired source may contain Orbit's private tables. Persistent
  // triggers and views are rejected before opening the native engine.
  const portable = paired
    ? objects.filter((row) => row.type !== "table" || !/^orbit_[a-z0-9_]+$/.test(String(row.name)))
    : objects;
  if (portable.some((row) => row.type !== "table" || !collectionTables.has(String(row.name))))
    throw Error("Choose an unlinked collection without extension tables, triggers or views.");
  if (portable.length !== collectionTables.size)
    throw Error("The collection is missing required tables.");
}

export async function stageDatabase(
  source: string,
  scratch: string,
  destination: string,
  key: string,
  rotation?: RotationSource,
) {
  await snapshotSource(source, scratch, rotation);
  const initialize = () => initializeSeed(source, scratch, key, Boolean(rotation));
  if (rotation) reseedRotationCopy(scratch, rotation, initialize);
  else initialize();
  using db = openCollection(scratch);
  db.query("VACUUM INTO ?", [destination]);
  const [notes, cards, reviews] = ["notes", "cards", "revlog"].map((table) =>
    Number(db.query("SELECT count(*) FROM " + table)[0][0]),
  );
  return { notes, cards, reviews };
}

// The migration verifier applies exactly this projection to a separate
// backup copy before comparing the portable scheduler settings.
export function projectPreferences(scratch: string) {
  {
    using db = new DatabaseSync(scratch, { allowExtension: false });
    db.exec("PRAGMA trusted_schema=OFF");
    // Preserve scheduling inputs and library maps, discard device preferences.
    // Rebuild the database below to leave deleted data and free pages behind.
    db.exec(`DELETE FROM config WHERE key NOT IN (
      'creationOffset','firstDayOfWeek','rollover','lastUnburied','collapseTime','newSpread',
      'nextPos','schedVer','sched2021','dayLearnFirst','fsrs','fsrsShortTermWithStepsEnabled',
      'loadBalancerEnabled','applyAllParentLimits','newCardsIgnoreReviewLimit',
      'orbitDeckCovers','savedFilters','flagLabels'
    );
    UPDATE col SET conf='',models='',decks='',dconf='',tags='';`);
  }
  // Native SQLite supplies Anki's custom collations for integrity checks
  // and VACUUM. Only the private snapshot is modified by opening Anki.
  {
    using db = openCollection(scratch);
    if (db.query("PRAGMA quick_check")[0]?.[0] !== "ok")
      throw Error("Damaged collection snapshot.");
    // Apply the same per-entry projection as incremental writes. In particular,
    // an old cover must not carry additional add-on data into the seed.
    const items = db.invoke<Record<string, unknown>>("OrbitSync", { action: "libraryItems" });
    for (const [name, map] of Object.entries(items)) {
      db.query("UPDATE config SET val=CAST(? AS BLOB) WHERE key=?", [JSON.stringify(map), name]);
    }
  }
}

function initializeSeed(source: string, scratch: string, key: string, rotation: boolean) {
  projectPreferences(scratch);
  {
    using db = openCollection(scratch);
    const [[created]] = db.query("SELECT crt FROM col");
    const seed = rotation ? [] : readStudySeed(source, Number(created));
    db.invoke("OrbitSync", { action: "enable", key, seed });
  }
}
