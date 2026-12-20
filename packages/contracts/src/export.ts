export const exportFormats = ["apkg", "colpkg", "notes", "cards", "ankipatch"] as const;
export type ExportFormat = (typeof exportFormats)[number];
export const exportOptions = [
  "media",
  "scheduling",
  "presets",
  "legacy",
  "html",
  "tags",
  "deck",
  "notetype",
  "guid",
] as const;
export type ExportOption = (typeof exportOptions)[number];
export interface ExportSelection {
  /** Determines how to interpret the current input. */
  mode: "cards" | "notes";
  /** Identifiers included in this selection. */
  ids: number[];
}
export interface ExportRequest {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Format used to encode or present this data. */
  format: ExportFormat;
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Items included in the current selection. */
  selection?: ExportSelection;
  /** Content to include in the export. */
  include: ExportOption[];
  /** Study changes to preview or apply. */
  patch?: { name: string; exact: boolean; collectionId: string };
}
export type ExportResult = { saved: false } | { saved: true; name: string; count: number | null };
