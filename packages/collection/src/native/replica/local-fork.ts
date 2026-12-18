// Rollback must preserve changes made after enrollment, even when a relay
// is offline. Capture the visible collection and keep the original paired
// profile as the only authority for retries, private history and conflicts.
//
//    closed replica -> scratch backup -> strip replica tables -> VACUUM
//                         |                                      |
//                         +-------- verify portable rows <-------+
//                         +-------- active sets -> local sidecar
//
// Nothing here opens the source with a writable Anki connection. Anki can
// migrate schemas or change scheduler state just by opening a collection.
import { join } from "node:path";
import { rename } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { openCollection, openMediaJournal, stripReplicaFromSnapshot } from "@orbit/anki-core";
import { checkRecoveryProfile, copyRecoveryMedia } from "@orbit/anki-core/maintenance";
import { snapshotAnkiDatabase } from "@orbit/anki-renderer/node/snapshot";
import { forkActiveSets } from "../study-set-storage.ts";
import { checkSnapshotSchema, collectionTables } from "./seed.ts";
import { inspectReplica } from "./inspect.ts";

function verifyRows(local: string, source: string) {
  checkSnapshotSchema(local, false);
  using core = openCollection(local);
  if (inspectReplica(core).state !== "local" || core.query("PRAGMA quick_check")[0]?.[0] !== "ok")
    throw Error("The local copy failed integrity checks.");
  core.query("ATTACH DATABASE ? AS original", [source]);
  for (const table of collectionTables) {
    // Only synchronization and open-time metadata in col may differ.
    // All reviews, scheduler fields, deck settings and note data must agree.
    const columns = table === "col" ? "crt,ver,conf,models,decks,dconf,tags" : "*";
    const a = "SELECT " + columns + " FROM main." + table;
    const b = "SELECT " + columns + " FROM original." + table;
    if (
      core.query(
        "SELECT EXISTS(" + a + " EXCEPT " + b + ") OR EXISTS(" + b + " EXCEPT " + a + ")",
      )[0][0]
    )
      throw Error("Local copy differs from the paired collection in " + table);
  }
}

function forkDatabase(copy: string, scratch: string, destination: string, key: string) {
  const privateCopy = join(scratch, "portable.anki2");
  let sets, status;
  {
    using core = openCollection(copy);
    if (inspectReplica(core).state !== "paired")
      throw Error("Expected a complete paired collection.");
    status = core.invoke<{ pending: number; conflicts: number }>("OrbitSync", {
      action: "enable",
      key,
    });
    const jobs = core.invoke<{ pending: number }>("OrbitSync", { action: "mediaJobCount" });
    if (jobs.pending) throw Error("Finish saving attachments before exporting a local copy.");
    sets = forkActiveSets(core, destination);
    core.query("VACUUM INTO ?", [privateCopy]);
  }
  {
    using db = new DatabaseSync(privateCopy, { allowExtension: false });
    db.exec("PRAGMA trusted_schema=OFF");
    stripReplicaFromSnapshot(db);
    // Orbit edits may not carry Anki's incremental upload markers. Make
    // the next deliberate sign-in require a full reconciliation decision.
    db.exec("UPDATE col SET ls=0, scm=max(scm+1, CAST(unixepoch('subsec')*1000 AS INTEGER))");
  }
  {
    using clean = openCollection(privateCopy);
    clean.query("VACUUM INTO ?", [destination]);
  }
  verifyRows(destination, copy);
  return { sets, pending: status.pending, conflicts: status.conflicts };
}

export async function stageLocalFork(
  source: string,
  scratch: string,
  profile: string,
  key: string,
) {
  checkRecoveryProfile(source, key);
  const copy = join(scratch, "collection.anki2");
  await snapshotAnkiDatabase(join(source, "collection.anki2"), copy);
  checkSnapshotSchema(copy, true);
  const verifyMedia = await copyRecoveryMedia(source, scratch);
  const media = join(scratch, "collection.media");
  // Open the disposable journal only. A status read may initialize the
  // inventory of a just-paired profile. Never silently omit partial files.
  const state = await openMediaJournal(
    media,
    key,
  )<{ seedRemaining?: number; receiving: number; pending: number; conflicts: number }>("status");
  if (state.seedRemaining || state.receiving)
    throw Error("Finish receiving attachments before exporting a local copy.");
  const result = forkDatabase(copy, scratch, join(profile, "collection.anki2"), key);
  await verifyMedia();
  await rename(media, join(profile, "collection.media"));
  return { ...result, mediaPending: state.pending, mediaConflicts: state.conflicts };
}
