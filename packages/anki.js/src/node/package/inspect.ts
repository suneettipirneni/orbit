import { resolve } from "node:path";
import { Worker } from "node:worker_threads";
import type { PackageFileIdentity } from "../../types.ts";

export interface PackageInspection {
  /** Version used to distinguish successive snapshots. */
  version: number;
  /** Number of media files in the current scope. */
  mediaFiles: number;
  /** Totals grouped by category. */
  counts: { decks: number; notes: number; cards: number; reviews: number };
}

export interface InspectionOptions {
  /** Maximum unpacked SQLite bytes. Defaults to 4 GiB. */
  maxDatabaseBytes?: number;
  /** Optional identity of a previously selected regular file, from bigint stat fields. */
  expectedFile?: PackageFileIdentity;
}

export function inspectAnkiPackage(
  path: string,
  options: InspectionOptions = {},
): Promise<PackageInspection> {
  return new Promise((accept, reject) => {
    const maxDatabaseBytes = options.maxDatabaseBytes ?? 4 * 1024 ** 3;
    if (!Number.isSafeInteger(maxDatabaseBytes) || maxDatabaseBytes < 1)
      throw Error("Choose a positive inspection size limit.");
    const worker = new Worker(new URL("./inspect-worker.ts", import.meta.url), {
      execArgv: [],
      workerData: { path: resolve(path), maxDatabaseBytes, expectedFile: options.expectedFile },
    });
    worker.once("message", accept);
    worker.once("error", reject);
    worker.once("exit", (code) => reject(Error("Package inspection stopped (" + code + ").")));
  });
}
