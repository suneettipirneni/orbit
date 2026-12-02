import { captureExportSource, type ExportSource } from "./export-source.ts";
import { link, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { repairHistoricalMetadata } from "./deck-legacy-source.ts";
import { emptyDeckBytes, writeModernMetadata } from "./deck-metadata-db.ts";
import { applyDeckScheduling, type DeckSchedulingOptions } from "./deck-scheduling.ts";
import { gatherDeckData, type DeckSelection } from "./deck-selection.ts";
import { downgradeSnapshot } from "./schema11.ts";
import { enableSnapshotMetadataScans } from "./snapshot-collation.ts";

export type PrepareDeckDatabaseOptions = ExportSource &
  DeckSchedulingOptions &
  DeckSelection & {
    outputSchema?: 11 | 18;
    /** A new output filename. The caller owns installation/publication. */
    outputPath: string;
  };

function prepareMetadata(path: string) {
  const snapshot = new DatabaseSync(path, { allowExtension: false });
  try {
    snapshot.exec("PRAGMA trusted_schema=OFF");
    const version = snapshot.prepare("SELECT ver FROM col").get()?.ver;
    if (version === 18) enableSnapshotMetadataScans(snapshot);
    else if (version === 11) repairHistoricalMetadata(snapshot);
    else throw Error("Deck package export requires Anki schema 11 or 18.");
    return version;
  } finally {
    snapshot.close();
  }
}

/** Assemble a shareable DB from allowlisted rows, independent of the source. */
export async function prepareDeckDatabase(
  options: PrepareDeckDatabaseOptions,
): Promise<{ notes: number }> {
  const scratch = await mkdtemp(join(dirname(options.outputPath), ".orbit-apkg-"));
  try {
    const copied = join(scratch, "source.sqlite");
    await captureExportSource(options, copied);
    const version = prepareMetadata(copied);
    const stagePath = join(scratch, "selected.sqlite");
    await writeFile(stagePath, await emptyDeckBytes(version), { flag: "wx", mode: 0o600 });
    const stage = new DatabaseSync(stagePath, { allowExtension: false });
    const target = options.outputSchema ?? version;
    const finalPath = target === 18 ? join(scratch, "package.sqlite") : stagePath;
    let notes: number;
    try {
      stage.exec("PRAGMA trusted_schema=OFF");
      if (version === 18) enableSnapshotMetadataScans(stage);
      stage.prepare("ATTACH DATABASE ? AS src").run(copied);
      stage.exec("BEGIN");
      gatherDeckData(stage, options, version === 18);
      applyDeckScheduling(stage, options);
      stage.exec("COMMIT;DETACH src");
      notes = Number(stage.prepare("SELECT count(*) AS n FROM notes").get()!.n);
      if (target === 18) await writeModernMetadata(stage, finalPath, version);
      else if (version === 11) stage.exec("VACUUM");
    } finally {
      stage.close();
    }
    if (target === 11 && version === 18) downgradeSnapshot(stagePath);
    if (target === 18) {
      const result = new DatabaseSync(finalPath, { allowExtension: false });
      try {
        result.exec("PRAGMA trusted_schema=OFF");
        result.prepare("ATTACH DATABASE ? AS selected").run(stagePath);
        result.exec("BEGIN");
        for (const table of ["notes", "cards", "revlog"])
          result.exec("INSERT INTO " + table + " SELECT * FROM selected." + table);
        result.exec("COMMIT; DETACH selected");
      } finally {
        result.close();
      }
    }
    // Linking publishes atomically and refuses to overwrite an existing path.
    await link(finalPath, options.outputPath);
    return { notes };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
