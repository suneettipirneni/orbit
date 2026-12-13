import { writeTransferExport } from "./write-transfer-export.ts";

import { mkdtemp, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import type { Call, Commands, ExportRequest, ExportResult } from "@orbit/contracts";
import { exportDestination } from "./export-destination.ts";
import { transferDeckName } from "@orbit/collection/transfer-metadata";

type Context = Commands["transferContext"]["output"];
const formats = {
  ankipatch: "Study set",
  notes: "Notes in plain text",
  cards: "Cards in plain text",
  apkg: "Deck package",
  colpkg: "Collection package",
};

export async function exportWorkspaceFile(
  choose: (picker: {
    suggested: string;
    extension: string;
    label: string;
  }) => Promise<string | null>,
  context: Context,
  options: ExportRequest,
  call: Call,
  check: () => void,
  protect: <T>(operation: () => Promise<T>) => Promise<T>,
  confirm: (prompt: Commands["confirmTransfer"]["input"]) => Promise<boolean>,
): Promise<ExportResult> {
  const { profile, format } = options;
  if (profile !== context.profile) throw new Error("Reopen Export in the current profile.");
  const deck =
    options.deckId === undefined
      ? undefined
      : transferDeckName(join(context.folder, "collection.anki2"), options.deckId);
  const extension = format === "notes" || format === "cards" ? "txt" : format;
  const stem =
    options.format === "ankipatch" && options.patch?.name.trim()
      ? options.patch.name.trim().replace(/[\\/:*?"<>|]/g, "_")
      : options.selection
        ? "Selected " + options.selection.mode
        : (deck || profile).replace(/[\\/:*?"<>|]/g, "_");
  const suggested =
    (format === "apkg" && /^(?:collection|backup-.*)$/i.test(stem) ? "Deck - " : "") +
    stem +
    "." +
    extension;
  const path = await choose({ suggested, extension, label: formats[format] });
  check();
  if (!path) return { saved: false };
  const dest = await exportDestination(path, extension, dirname(context.folder));
  await call("rememberTransferDirectory", { profile, kind: "export", directory: dest.folder });
  if (
    dest.confirm &&
    !(await confirm({
      profile,
      collectionId: context.collectionId,
      title: "Replace existing file?",
      message: dest.name + " already exists in " + dest.folder + ".",
      action: "Replace file",
    }))
  )
    return { saved: false };
  check();
  return protect(async () => {
    const staging = await mkdtemp(join(dest.folder, ".orbit-export-"));
    try {
      const path = join(staging, dest.name);
      const count = await writeTransferExport(options, path, context, call, check);
      check();
      await call("verifyImportCollection", { profile, collectionId: context.collectionId });
      check();
      await dest.publish(path);
      return { saved: true, name: dest.name, count };
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  });
}
