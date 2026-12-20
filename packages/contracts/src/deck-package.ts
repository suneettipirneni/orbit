import type { ImportReport } from "./text-import";
import type { CollectionTransfer, FullSyncDirection } from "./sync";

export interface DeckPackageOptions {
  /** Preserve scheduling information in the package. */
  with_scheduling: boolean;
  /** Include deck preset definitions in the package. */
  with_deck_configs: boolean;
  /** Allow compatible note types to merge during import. */
  merge_notetypes: boolean;
  /** Import policy for existing notes. */
  update_notes: number;
  /** Import policy for existing note types. */
  update_notetypes: number;
}

export interface WorkspacePrompt {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Heading shown to the user. */
  title: string;
  /** Text to present to the user. */
  message: string;
  /** Primary action offered to the user. */
  action: string | null;
  /** Progress of the current transfer. */
  transfer?: CollectionTransfer;
  /** Additional details for troubleshooting the operation. */
  diagnostics?: string;
  /** Text used for the dismissal button. */
  dismissLabel?: string;
  /** Details of the pending whole-collection transfer. */
  fullSync?: { directions: FullSyncDirection[] };
  /** Settings used when processing the Anki package. */
  packageOptions?: DeckPackageOptions;
  /** Totals for the pending import. */
  importCounts?: ImportCounts;
  /** Deck that receives imported cards. */
  destinationDeck?: string;
  /** Whether the operation is in progress. */
  working?: boolean;
  /** Outcome of the completed import. */
  importResult?: { summary: ImportReport; token: string };
}

export interface ImportCounts {
  /** Number of notes in the current scope. */
  notes: number;
  /** Number of cards in the current scope. */
  cards?: number;
  /** Number of reviews in the current scope. */
  reviews?: number;
  /** Number of media files in the current scope. */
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
