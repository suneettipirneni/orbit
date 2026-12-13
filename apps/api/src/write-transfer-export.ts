import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  snapshotAnkiDatabase,
  writeCollectionPackage,
  writeDeckPackage,
} from "@orbit/anki-renderer/node";
import { writeNoteText } from "@orbit/collection/note-text-export";
import { writeCardText } from "@orbit/collection/card-text-export";
import type { Call, Commands, ExportRequest } from "@orbit/contracts";

export async function writeTransferExport(
  options: ExportRequest,
  outputPath: string,
  context: Commands["transferContext"]["output"],
  call: Call,
  check: () => void,
) {
  async function capture(path: string) {
    check();
    const identity = { profile: context.profile, collectionId: context.collectionId };
    await call("verifyImportCollection", identity);
    check();
    await snapshotAnkiDatabase(join(context.folder, "collection.anki2"), path);
    check();
    await call("verifyImportCollection", identity);
    check();
  }
  if (options.format === "ankipatch") {
    if (!options.selection || options.selection.mode !== "cards")
      throw Error("Select individual cards first.");
    const patch = await call("createStudyPatch", {
      collectionId: options.patch?.collectionId ?? context.collectionId,
      ids: options.selection.ids,
      exact: options.patch?.exact ?? true,
    });
    await writeFile(outputPath, patch.text, { flag: "wx", mode: 0o600 });
    return patch.count;
  }
  if (options.format === "notes" || options.format === "cards") {
    const scratch = await mkdtemp(join(tmpdir(), "orbit-snapshot-"));
    try {
      const path = join(scratch, "collection.anki2");
      await capture(path);
      if (options.format === "notes") return await writeNoteText(path, outputPath, options);
      return await writeCardText(path, outputPath, options, context.language);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
  const common = {
    async createSnapshot(path: string) {
      await capture(path);
    },
    outputPath,
    legacy: options.include.includes("legacy"),
    mediaDirectory: options.include.includes("media")
      ? join(context.folder, "collection.media")
      : undefined,
  };
  if (options.format === "apkg") {
    const result = await writeDeckPackage({
      ...common,
      deckId: options.deckId,
      selection: options.selection,
      withScheduling: options.include.includes("scheduling"),
      withDeckConfigs: options.include.includes("presets"),
    });
    return result.notes;
  }
  await writeCollectionPackage(common);
  return null;
}
