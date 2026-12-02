import { constants } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { inspectAnkiPackage, prepareMnemosyneImport } from "@orbit/anki-renderer/node";
import type { Call, Commands } from "@orbit/contracts";
import { deckImportPresets, transferDeckName } from "@orbit/collection/transfer-metadata";
import { verifyArchiveCopy } from "./verify-archive-copy.ts";

// The Electron single-instance lock is held before recovery. Only this
// installation's disposable import directories live under this root.
export async function openImportStaging(userData: string) {
  const folder = join(userData, "import-staging");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory() && /^input-[A-Za-z0-9]{6}$/.test(entry.name))
      await rm(join(folder, entry.name), { recursive: true, force: true });
  }
  return folder;
}

async function prepareArchive(source: string, copy: string, check: () => void) {
  const before = await stat(source, { bigint: true });
  if (!before.isFile()) throw Error("Choose an Anki package file.");
  await copyFile(source, copy, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
  await verifyArchiveCopy(source, copy, before);
  check();
  const { counts, mediaFiles } = await inspectAnkiPackage(copy);
  return { notes: counts.notes, cards: counts.cards, reviews: counts.reviews, mediaFiles };
}

export async function importStudyFile(
  source: string,
  staging: string,
  context: Commands["transferContext"]["output"],
  engine: Call,
  check: () => void,
) {
  const filename = basename(source);
  const database = /\.db$/i.test(filename);
  if (!database && !/\.(?:apkg|zip)$/i.test(filename))
    throw Error("Choose a supported deck package or Mnemosyne database.");
  const folder = await mkdtemp(join(staging, "input-"));
  try {
    const path = join(folder, database ? "notes.json" : "deck.apkg");
    const counts = database
      ? await prepareMnemosyneImport({
          databasePath: source,
          outputPath: path,
          deckId: context.currentDeckId,
        })
      : await prepareArchive(source, path, check);
    check();
    const collection = { profile: context.profile, collectionId: context.collectionId };
    const db = join(context.folder, "collection.anki2");
    const prompt = database
      ? {
          kind: "mnemosyne" as const,
          deckId: context.currentDeckId,
          destinationDeck: transferDeckName(db, context.currentDeckId),
        }
      : { kind: "deck" as const, packageOptions: deckImportPresets(db) };
    await engine("verifyImportCollection", collection);
    check();
    return await engine("importPreparedFile", {
      ...collection,
      filename,
      path,
      counts,
      ...prompt,
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
