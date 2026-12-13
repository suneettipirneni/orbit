import type { ExportFormat, ExportOption } from "@orbit/contracts";

export const formats = {
  ankipatch: ["Current suspension states", ".ankipatch"],
  apkg: ["Deck package", ".apkg"],
  colpkg: ["Collection package", ".colpkg"],
  notes: ["Notes as text", ".txt"],
  cards: ["Cards as text", ".txt"],
} satisfies Record<ExportFormat, [string, string]>;
export const formatOptions: Record<ExportFormat, ExportOption[]> = {
  ankipatch: [],
  apkg: ["scheduling", "presets", "media", "legacy"],
  colpkg: ["media", "legacy"],
  notes: ["html", "tags", "deck", "notetype", "guid"],
  cards: ["html"],
};
export const labels: Record<ExportOption, string> = {
  scheduling: "Review history and scheduling",
  presets: "Deck presets",
  media: "Images, audio and video",
  legacy: "Support older Anki versions",
  html: "HTML formatting",
  tags: "Tags",
  deck: "Deck name",
  notetype: "Note type",
  guid: "Unique note identifier",
};
