export interface ImportOptions {
  deckId: number | null;
  typeId: number | null;
  fields: number[];
  tagsColumn: number;
  html: boolean;
  duplicates: number;
  scope: number;
  tags: string;
  updatedTags: string;
}
export interface TextPreview {
  token: string;
  name: string;
  bytes: number;
  modified: number;
  delimiter: number;
  fixedDelimiter: boolean;
  fixedHtml: boolean;
  deckColumn: number;
  deckName: string;
  typeColumn: number;
  guidColumn: number;
  labels: string[];
  rows: string[][];
  types: { id: number; name: string; fields: string[] }[];
  /** Import targets include decks hidden from the study-queue overview. */
  decks?: { id: number; name: string }[];
  defaults: ImportOptions;
}
export interface ImportReport {
  warning?: string;
  found: number;
  groups: { key: string; label: string; count: number; examples: string[][] }[];
}

export interface ImportCollection {
  profile: string;
  collectionId: string;
}
export interface TextImportContext {
  types: TextPreview["types"];
  decks: { id: number; name: string }[];
  defaultDeckId: number;
  defaultTypeId: number;
  duplicates: number;
  scope: number;
}
