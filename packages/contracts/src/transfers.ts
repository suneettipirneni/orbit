import type { ImportCollection, ImportOptions, ImportReport, TextPreview } from "./text-import.ts";
import type { ExportRequest, ExportResult } from "./export.ts";
import type { FullSyncDirection } from "./sync.ts";
import type { DeckPackageOptions, ImportCounts, WorkspacePrompt } from "./deck-package.ts";

export interface TransferCommands {
  importRows: { input: { token: string; group: string; offset: number }; output: string[][] };
  chooseImport: { input: Record<string, never>; output: TextPreview | null };
  parseImport: { input: { token: string; delimiter: number }; output: TextPreview };
  commitImport: { input: { token: string; options: ImportOptions }; output: ImportReport };
  discardImport: { input: { token: string }; output: void };
  exportFile: { input: ExportRequest; output: ExportResult };
  workspacePrompt: {
    input: Record<string, never>;
    output: WorkspacePrompt | null;
  };
  answerWorkspacePrompt: {
    input: {
      ticket: string;
      accepted: boolean;
      options?: DeckPackageOptions;
      direction?: FullSyncDirection;
    };
    output: null;
  };
  chooseTransferImport: {
    input: Record<string, never>;
    output: (ImportCollection & { path: string }) | null;
  };
  chooseExportPath: {
    input: ImportCollection & { suggested: string; extension: string; label: string };
    output: string | null;
  };
  verifyImportCollection: { input: ImportCollection; output: null };
  applyMappedNotes: {
    input: ImportCollection & {
      path: string;
      logPath: string;
      typeId: number | null;
      deckId: number | null;
      fields: string[];
    };
    output: { found: number; detailsSaved: boolean };
  };
  transferContext: {
    input: Record<string, never>;
    output: {
      profile: string;
      collectionId: string;
      folder: string;
      language: string;
      currentDeckId: number;
      importDirectory: string;
      exportDirectory: string;
    };
  };
  releaseCollectionForImport: { input: ImportCollection & { backup: boolean }; output: null };
  resumeImportedCollection: { input: { profile: string; restoredBackup?: boolean }; output: null };
  commitPreparedFile: {
    input: TransferCommands["importPreparedFile"]["input"] & {
      options?: DeckPackageOptions;
      logPath: string;
    };
    output: null;
  };
  importPreparedFile: {
    input: ImportCollection & {
      path: string;
      filename: string;
      counts: ImportCounts;
    } & (
        | { kind: "deck"; packageOptions: DeckPackageOptions }
        | { kind: "mnemosyne"; deckId: number; destinationDeck: string }
      );
    output: null;
  };
  chooseMediaFile: {
    input: ImportCollection & { name?: string };
    output: string | null;
  };
  rememberTransferDirectory: {
    input: { profile: string; kind: "import" | "export"; directory: string };
    output: null;
  };
  confirmTransfer: {
    input: ImportCollection & { title: string; message: string; action: string };
    output: boolean;
  };
  openPackageFile: { input: { path: string }; output: null };
}
