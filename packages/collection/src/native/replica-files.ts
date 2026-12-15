// Check the files *before* opening Anki. It can create a new database
// or media folder, which is useful for a new library. For an existing
// replica, that would erase the evidence that a restore was incomplete.
//
//   journal remembers    bird.jpg, song.mp3
//   folder on disk       missing
//   create empty folder  scanner would send two deletions to every peer
//   stop here instead    owner can restore the folder and reopen safely
//
// A directory that still exists can legitimately be empty. Individual
// file additions and deletions continue to go through the media scanner.

import type { CoreCollection } from "@orbit/anki-core";
import { lstatSync, statSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { inspectReplica } from "./replica/inspect.ts";

export function checkReplicaFiles(database: string) {
  const profile = dirname(database);
  const journal = lstatSync(join(profile, "orbit-media"), { throwIfNoEntry: false });
  const link = lstatSync(join(profile, "orbit-sync.json"), { throwIfNoEntry: false });
  if (!journal && !link) return;

  const file = statSync(database, { throwIfNoEntry: false });
  if (!file?.isFile() || !file.size)
    throw Error(
      "The paired database is missing or empty. Restore the original collection before studying.",
    );
  if (!journal) return;
  // A partial restore can replace the database *and* lose its link. The
  // surviving media journal still identifies this as a paired directory.
  if (!link) throw Error("Restore this replica’s orbit-sync.json before opening.");
  const media = database.slice(0, database.length - extname(database).length) + ".media";
  if (!lstatSync(media, { throwIfNoEntry: false })?.isDirectory())
    throw Error("Restore the original collection.media folder before opening this profile.");
}

// Once Anki is open we can check the other half of the pairing. Only a
// profile with no link AND no private tables is eligible for ordinary
// Anki sync and collection replacement. A missing cursor table alone is
// not proof of that. A damaged file may still hold unsent grades.
//
//   link     database                   owner
//   absent   no Orbit objects           local
//   present  valid stream and outbox    Orbit (then verify key on open)
//   other combinations                  stop before enabling either writer
export function replicaLinkPath(core: CoreCollection) {
  const path = join(dirname(core.databasePath), "orbit-sync.json");
  const linked = lstatSync(path, { throwIfNoEntry: false });
  const { state } = inspectReplica(core);
  if (!linked && state === "local") return;
  if (state === "incomplete")
    throw Error(
      "Restore the original seeded Orbit replica before opening. Its sync history is incomplete.",
    );
  if (state !== "paired") throw Error("Pair with a seeded Orbit replica before syncing.");
  if (!linked) throw Error("Restore this replica’s orbit-sync.json before opening.");
  return path;
}
