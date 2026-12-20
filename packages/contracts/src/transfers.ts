import type { ImportCollection, ImportOptions, ImportReport, TextPreview } from "./text-import.ts";
import type { ExportRequest, ExportResult } from "./export.ts";
import type { FullSyncDirection } from "./sync.ts";
import type { DeckPackageOptions, ImportCounts, WorkspacePrompt } from "./deck-package.ts";

export interface TransferCommands {
  /** Import rows. */
  importRows: { input: { token: string; group: string; offset: number }; output: string[][] };
  /** Choose import. */
  chooseImport: { input: Record<string, never>; output: TextPreview | null };
  /** Parse import. */
  parseImport: { input: { token: string; delimiter: number }; output: TextPreview };
  /** Commit import. */
  commitImport: { input: { token: string; options: ImportOptions }; output: ImportReport };
  /** Discard import. */
  discardImport: { input: { token: string }; output: void };
  /** Export file. */
  exportFile: { input: ExportRequest; output: ExportResult };
  /** Request workspace prompt. */
  workspacePrompt: {
    input: Record<string, never>;
    output: WorkspacePrompt | null;
  };
  /** Answer workspace prompt. */
  answerWorkspacePrompt: {
    input: {
      ticket: string;
      accepted: boolean;
      options?: DeckPackageOptions;
      direction?: FullSyncDirection;
    };
    output: null;
  };
  /** Choose transfer import. */
  chooseTransferImport: {
    input: Record<string, never>;
    output: (ImportCollection & { path: string }) | null;
  };
  /** Choose export path. */
  chooseExportPath: {
    input: ImportCollection & { suggested: string; extension: string; label: string };
    output: string | null;
  };
  /** Verify import collection. */
  verifyImportCollection: { input: ImportCollection; output: null };
  /** Apply mapped notes. */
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
  /** Request transfer context. */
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
  /** Release collection for import. */
  releaseCollectionForImport: { input: ImportCollection & { backup: boolean }; output: null };
  /** Resume imported collection. */
  resumeImportedCollection: { input: { profile: string; restoredBackup?: boolean }; output: null };
  /** Commit prepared file. */
  commitPreparedFile: {
    input: TransferCommands["importPreparedFile"]["input"] & {
      options?: DeckPackageOptions;
      logPath: string;
    };
    output: null;
  };
  /** Import prepared file. */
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
  /** Choose media file. */
  chooseMediaFile: {
    input: ImportCollection & { name?: string };
    output: string | null;
  };
  /** Remember transfer directory. */
  rememberTransferDirectory: {
    input: { profile: string; kind: "import" | "export"; directory: string };
    output: null;
  };
  /** Confirm transfer. */
  confirmTransfer: {
    input: ImportCollection & { title: string; message: string; action: string };
    output: boolean;
  };
  /** Open package file. */
  openPackageFile: { input: { path: string }; output: null };
}
