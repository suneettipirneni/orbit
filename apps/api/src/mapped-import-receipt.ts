import { rm } from "node:fs/promises";
import { join } from "node:path";
import { openAnkiImportLog } from "@orbit/anki-renderer/node";
import type { Commands, ImportCollection, ImportReport } from "@orbit/contracts";

export function mappedImportReceipt(
  folder: string,
  collection: ImportCollection,
  token: string,
  result: Commands["applyMappedNotes"]["output"],
) {
  let log: Awaited<ReturnType<typeof openAnkiImportLog>> | undefined;
  async function read() {
    return (log ??= await openAnkiImportLog(join(folder, "result.pb")));
  }
  return {
    collection,
    token,
    async summary(): Promise<ImportReport> {
      if (result.detailsSaved) {
        try {
          return (await read()).report;
        } catch {
          // The collection transaction already succeeded. Retrying can read the file again.
        }
      }
      return {
        found: result.found,
        groups: [],
        warning: "Import finished. Detailed results are unavailable.",
      };
    },
    async rows(group: string, offset: number) {
      if (!result.detailsSaved) throw Error("Detailed import results are unavailable.");
      return (await read()).rows(group, offset);
    },
    async close() {
      try {
        await log?.close();
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}
