import type { ImportReport } from "./text-import";
import type { CollectionTransfer, FullSyncDirection } from "./sync";

export interface DeckPackageOptions {
  with_scheduling: boolean;
  with_deck_configs: boolean;
  merge_notetypes: boolean;
  update_notes: number;
  update_notetypes: number;
}

export interface WorkspacePrompt {
  ticket: string;
  title: string;
  message: string;
  action: string | null;
  transfer?: CollectionTransfer;
  diagnostics?: string;
  dismissLabel?: string;
  fullSync?: { directions: FullSyncDirection[] };
  packageOptions?: DeckPackageOptions;
  importCounts?: ImportCounts;
  destinationDeck?: string;
  working?: boolean;
  importResult?: { summary: ImportReport; token: string };
}

export interface ImportCounts {
  notes: number;
  cards?: number;
  reviews?: number;
  mediaFiles?: number;
}

export function validDeckPackageOptions(value: unknown): value is DeckPackageOptions {
  if (!value || typeof value !== "object") return false;
  const fields = value as Record<string, unknown>;
  return (
    Object.keys(fields).length === 5 &&
    [fields.with_scheduling, fields.with_deck_configs, fields.merge_notetypes].every(
      (v) => typeof v === "boolean",
    ) &&
    [fields.update_notes, fields.update_notetypes].every((v) => v === 0 || v === 1 || v === 2)
  );
}
