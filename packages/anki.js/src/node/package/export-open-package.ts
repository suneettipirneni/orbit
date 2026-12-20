import { mkdtempSync } from "node:fs";
import { link, mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import type { ExportOptions } from "../collection.ts";
import { writeCollectionPackage } from "./write-collection.ts";
import { writeDeckPackage } from "./write-deck.ts";

export async function exportOpenPackage(
  file: string,
  options: ExportOptions,
  mediaDirectory: string,
  snapshot: (path: string) => Promise<void>,
) {
  const target = resolve(file);
  const extension = extname(target).toLowerCase();
  if (extension !== ".apkg" && extension !== ".colpkg")
    throw Error("Choose an .apkg deck package or a .colpkg collection package.");
  if (
    extension === ".colpkg" &&
    (options.deckId !== undefined ||
      options.withScheduling === false ||
      options.withDeckConfigs === false)
  )
    throw Error("A collection package includes every deck, its scheduling and its presets.");
  // Queue the owner's snapshot in call order, before a following edit or close.
  const folder = mkdtempSync(join(tmpdir(), "orbit-package-snapshot-"));
  try {
    const databasePath = join(folder, "collection.anki2");
    await snapshot(databasePath);
    const staging = await mkdtemp(join(dirname(target), ".orbit-package-export-"));
    try {
      const outputPath = join(staging, "export" + extension);
      const source = {
        ...options,
        createSnapshot: (path: string) => rename(databasePath, path),
        outputPath,
        mediaDirectory: options.withMedia === false ? undefined : mediaDirectory,
      };
      const result =
        extension === ".colpkg"
          ? await writeCollectionPackage(source)
          : await writeDeckPackage(source);
      if (options.overwrite) await rename(outputPath, target);
      else await link(outputPath, target);
      return result.counts.notes;
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
