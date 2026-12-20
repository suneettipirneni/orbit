import { dirname } from "node:path";
import type { Commands, ImportCollection } from "@orbit/contracts";
import type { CoreCollection } from "@orbit/anki.js";
import { backupFolder, backupSummary, createBackup, saveBackupSettings } from "./backups.ts";
import { applyMappedNotes, commitPreparedFile } from "./imports.ts";
import { transferDirectories } from "./directories.ts";

export interface TransferCommandContext extends ImportCollection {
  /** Language used to load localized text. */
  language?: string;
  /** Releases the resources held for this transfer. */
  release?(): void | Promise<void>;
}

export function transferCommands(core: CoreCollection, context: TransferCommandContext) {
  const folder = dirname(core.databasePath);
  const dirs = transferDirectories(folder, context.profile);
  const { profile, collectionId } = context;
  function verifyProfile(expected: string) {
    if (expected !== profile) throw Error("The open profile changed. Choose the file again.");
  }
  function verify(input: ImportCollection) {
    verifyProfile(input.profile);
    if (input.collectionId !== collectionId)
      throw Error("The open collection changed. Choose the file again.");
    return null;
  }
  return {
    transferContext(): Commands["transferContext"]["output"] {
      return {
        folder,
        profile,
        collectionId,
        language: context.language ?? Intl.DateTimeFormat().resolvedOptions().locale,
        currentDeckId: Number(core.invoke<{ id: string }>("GetCurrentDeck").id),
        ...dirs.read(),
      };
    },
    verifyImportCollection: verify,
    rememberTransferDirectory(input: Commands["rememberTransferDirectory"]["input"]) {
      verifyProfile(input.profile);
      dirs.remember(input.kind, input.directory);
      return null;
    },
    applyMappedNotes(input: Commands["applyMappedNotes"]["input"]) {
      verify(input);
      return applyMappedNotes(core, input);
    },
    commitPreparedFile(input: Commands["commitPreparedFile"]["input"]) {
      verify(input);
      return commitPreparedFile(core, input);
    },
    backupLocation() {
      return { folder: backupFolder(core), profile, collectionId };
    },
    backupSummary(input: ImportCollection) {
      verify(input);
      return backupSummary(core);
    },
    createBackup() {
      return createBackup(core);
    },
    saveBackupSettings(input: Commands["saveBackupSettings"]["input"]) {
      verifyProfile(input.profile);
      return saveBackupSettings(core, input.previous, input.settings);
    },
    async releaseCollectionForImport(input: Commands["releaseCollectionForImport"]["input"]) {
      verify(input);
      // Check replacement permission before even rotating the backup set.
      if (!context.release) throw Error("Use a separate local profile for collection replacement.");
      if (!input.backup) createBackup(core);
      await context.release();
      return null;
    },
  };
}
