import { link, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Worker } from "node:worker_threads";

export interface PrepareMnemosyneImportOptions {
  /** Filesystem path to the collection database. */
  databasePath: string;
  /** New JSON filename. A successful caller owns cleanup after the engine import. */
  outputPath: string;
  /** Identifier of the deck in the collection. */
  deckId: number;
}

/** Convert a Mnemosyne SQLite collection to Anki's foreign-data JSON for import_json_file(). */
export async function prepareMnemosyneImport({
  databasePath,
  outputPath,
  deckId,
}: PrepareMnemosyneImportOptions): Promise<{ notes: number }> {
  if (!Number.isSafeInteger(deckId) || deckId <= 0)
    throw Error("Choose an existing destination deck.");

  const folder = await mkdtemp(join(dirname(outputPath), ".orbit-mnemosyne-"));
  try {
    const staging = join(folder, "data.json");
    const result = await new Promise<{ notes: number }>((accept, reject) => {
      const worker = new Worker(new URL("./worker.ts", import.meta.url), {
        execArgv: [],
        workerData: { databasePath: resolve(databasePath), outputPath: resolve(staging), deckId },
      });
      worker.once("message", accept);
      worker.once("error", reject);
      worker.once("exit", (code) => reject(Error("Mnemosyne import stopped (" + code + ").")));
    });
    await link(staging, outputPath);
    return result;
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}
