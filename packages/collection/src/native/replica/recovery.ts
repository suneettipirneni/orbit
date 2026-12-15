// A device may lose its link while its collection still holds weeks of
// unpublished work. Opening a new replica would create a fresh outbox.
// Read the existing fingerprint without installing tables or triggers.
//
//    manifest key -> SHA-256 of decoded bytes -> orbit_stream.identity
//    local edits ------------------------------> orbit_outbox (untouched)
//
// The normal native open repeats the identity check under its transaction
// before enabling writes. This earlier check protects publication of the link.
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

function checkJournal(journal: string, key?: string) {
  const file = join(journal, "state.sqlite");
  const state = lstatSync(file, { throwIfNoEntry: false });
  if (!state) {
    // Before the first attachment scan, only the seed inventory exists.
    // Once initialized, losing state.sqlite can mean losing queued uploads.
    if (
      lstatSync(join(journal, "journal.initialized"), { throwIfNoEntry: false }) ||
      !lstatSync(join(journal, "seed.json"), { throwIfNoEntry: false })?.isFile()
    )
      throw Error("Restore the original attachment journal first.");
    return;
  }
  if (!state.isFile() || !state.size) throw Error("Invalid attachment journal.");
  if (!key) return;
  using media = new DatabaseSync(file, { readOnly: true, allowExtension: false });
  media.exec("PRAGMA trusted_schema=OFF");
  // The native attachment journal fingerprints the hexadecimal string.
  // Collection storage fingerprints the 32 decoded bytes instead.
  const rows = media.prepare("SELECT identity FROM stream LIMIT 2").all();
  if (rows.length !== 1 || rows[0].identity !== createHash("sha256").update(key).digest("hex"))
    throw Error("The attachment journal belongs to a different collection.");
}

export function checkRecoveryProfile(profile: string, key?: string) {
  const path = join(profile, "collection.anki2");
  const journal = join(profile, "orbit-media");
  if (
    !lstatSync(profile).isDirectory() ||
    !lstatSync(path).isFile() ||
    !lstatSync(join(profile, "collection.media")).isDirectory() ||
    !lstatSync(journal).isDirectory()
  )
    throw Error("Restore the original collection, media and journal first.");
  checkJournal(journal, key);
  using db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name IN ('orbit_stream','orbit_outbox')",
    )
    .all();
  if (tables.length !== 2) throw Error("Expected a paired collection with its original outbox.");
  const rows = db
    .prepare(
      "SELECT identity, singleton=1 AND typeof(cursor)='integer' AND cursor>=0 AS valid FROM orbit_stream LIMIT 2",
    )
    .all();
  const identity = rows[0]?.identity;
  if (
    rows.length !== 1 ||
    !rows[0].valid ||
    typeof identity !== "string" ||
    !/^[a-f0-9]{64}$/.test(identity)
  )
    throw Error("Incomplete replica history.");
  if (
    key !== undefined &&
    (!/^[a-f0-9]{64}$/.test(key) ||
      createHash("sha256").update(Buffer.from(key, "hex")).digest("hex") !== identity)
  )
    throw Error("This invitation belongs to a different collection.");
}
