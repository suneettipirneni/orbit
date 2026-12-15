// Treat the user's collection as the source of a new copy. SQLite can
// keep committed rows outside the main file while it is open. A database
// backup reads a consistent view. Copying only the main file could miss
// recent reviews. Check the resulting schema before publishing anything,
// since pairing makes the starting state available to every new device.

import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCollection } from "@orbit/anki-core";
import { snapshotAnkiDatabase } from "../../../packages/anki-renderer/src/node/package/export-source.ts";
import { readStudySeed } from "../../../packages/collection/src/native/study-set-storage.ts";
import { checkName } from "./format.ts";

const tables = new Set([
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
export async function snapshotSource(source: string, scratch: string) {
  if (!(await lstat(source)).isFile()) throw Error("Choose a regular collection file.");
  await snapshotAnkiDatabase(source, scratch);
  using db = new DatabaseSync(scratch, { readOnly: true, allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  if (db.prepare("SELECT ver FROM col").get()?.ver !== 18)
    throw Error("Pairing requires a schema-18 collection.");
  const objects = db
    .prepare(
      "SELECT type,name FROM sqlite_schema WHERE type != 'index' AND name NOT GLOB 'sqlite_*'",
    )
    .all();
  if (objects.some((row) => row.type !== "table" || !tables.has(String(row.name))))
    throw Error("Choose an unlinked collection without extension tables, triggers or views.");
  if (objects.length !== tables.size) throw Error("The collection is missing required tables.");
}

export async function stageDatabase(
  source: string,
  scratch: string,
  destination: string,
  key: string,
) {
  await snapshotSource(source, scratch);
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
  using db = openCollection(scratch);
  if (db.query("PRAGMA quick_check")[0]?.[0] !== "ok") throw Error("Damaged collection snapshot.");
  // Apply the same per-entry projection as incremental writes. In particular,
  // an old cover must not carry additional add-on data into the seed.
  const items = db.invoke<Record<string, unknown>>("OrbitSync", { action: "libraryItems" });
  for (const [name, map] of Object.entries(items)) {
    db.query("UPDATE config SET val=CAST(? AS BLOB) WHERE key=?", [JSON.stringify(map), name]);
  }
  const [[created]] = db.query("SELECT crt FROM col");
  const seed = readStudySeed(source, Number(created));
  db.invoke("OrbitSync", { action: "enable", key, seed });
  db.query("VACUUM INTO ?", [destination]);
  const [notes, cards, reviews] = ["notes", "cards", "revlog"].map((table) =>
    Number(db.query("SELECT count(*) FROM " + table)[0][0]),
  );
  return { notes, cards, reviews };
}

export async function* mediaNames(source: string) {
  const stats = await lstat(source).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
    return undefined;
  });
  if (!stats) return;
  if (!stats.isDirectory()) throw Error("Expected a local media directory.");
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name === ".DS_Store" || entry.name === ".trash") continue;
    checkName(entry.name);
    if (!entry.isFile()) throw Error("Remove media symlinks or subfolders before pairing.");
    yield entry.name;
  }
}

export async function stageMedia(source: string, destination: string) {
  await mkdir(destination, { mode: 0o700 });
  let count = 0;
  for await (const name of mediaNames(source)) {
    const original = join(source, name);
    const before = await lstat(original);
    if (!before.isFile()) throw Error("Media changed during enrollment.");
    await copyFile(original, join(destination, name), constants.COPYFILE_EXCL);
    const after = await lstat(original);
    if (before.ino !== after.ino || before.ctimeMs !== after.ctimeMs)
      throw Error("Media changed during enrollment. Close the collection and try again.");
    count++;
  }
  return count;
}
