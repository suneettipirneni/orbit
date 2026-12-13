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
  mode: "cards" | "notes";
  ids: number[];
}
export interface ExportRequest {
  profile: string;
  format: ExportFormat;
  deckId?: number;
  selection?: ExportSelection;
  include: ExportOption[];
  patch?: { name: string; exact: boolean; collectionId: string };
}
export type ExportResult = { saved: false } | { saved: true; name: string; count: number | null };
