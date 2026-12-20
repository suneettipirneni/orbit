export const stockNoteTypes = {
  KIND_BASIC: "Basic",
  KIND_BASIC_AND_REVERSED: "Basic (and reversed card)",
  KIND_BASIC_OPTIONAL_REVERSED: "Basic (optional reversed card)",
  KIND_BASIC_TYPING: "Basic (type in the answer)",
  KIND_CLOZE: "Cloze",
  KIND_IMAGE_OCCLUSION: "Image Occlusion",
} as const;
export type StockNoteType = keyof typeof stockNoteTypes;

export function isStockNoteType(value: unknown): value is StockNoteType {
  return typeof value === "string" && Object.hasOwn(stockNoteTypes, value);
}

export interface CatalogTemplate {
  /** Name identifying this catalog template. */
  name: string;
  /** Content for the front side of the card. */
  front: string;
  /** Content for the back side of the card. */
  back: string;
  /** Image used to illustrate the question. */
  frontImage?: string;
  /** Image used to illustrate the answer. */
  backImage?: string;
  /** Representative example shown before applying the change. */
  sample: boolean;
  /** Identifier of the sample card. */
  sampleCardId?: number;
}
export interface CatalogType {
  /** Identifier for this catalog type. */
  id: number;
  /** Name identifying this catalog type. */
  name: string;
  /** Number of notes in the current scope. */
  notes: number;
  /** Identifier of the sample. */
  sampleId: number | null;
  /** Whether this note type uses cloze deletions. */
  cloze: boolean;
  /** Ordering applied to the result set. */
  sort: number;
  /** Note fields in schema order. */
  fields: { name: string; required: boolean }[];
  /** Templates included in this catalog type. */
  templates: CatalogTemplate[];
}
export interface LatexSettings {
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Version used to detect changes to the latex settings. */
  revision: string;
  /** Content above the main body. */
  header: string;
  /** Content below the main body. */
  footer: string;
  /** Generate scalable vector graphics. */
  svg: boolean;
}
export interface CatalogCommands {
  /** Request latex settings. */
  latexSettings: { input: { modelId: number }; output: LatexSettings };
  /** Save latex settings. */
  saveLatexSettings: { input: LatexSettings; output: void };
  /** Request catalog sample faces. */
  catalogSampleFaces: {
    input: { cardIds: number[] };
    output: Pick<CatalogTemplate, "front" | "back" | "frontImage" | "backImage">[];
  };
  /** Request type catalog. */
  typeCatalog: { input: Record<string, never>; output: CatalogType[] };
  /** Create stock type. */
  createStockType: { input: { kind: StockNoteType; name: string }; output: { id: number } };
  /** Preview restore type. */
  previewRestoreType: {
    input: { modelId: number };
    output: {
      ticket: string;
      name: string;
      notes: number;
      cards: number;
      original: StockNoteType | null;
      fields: string[];
      templates: string[];
      choices: { kind: StockNoteType; fields: string[]; templates: string[] }[];
    };
  };
  /** Restore type. */
  restoreType: { input: { ticket: string; kind: StockNoteType }; output: { canUndo: boolean } };
  /** Undo restore type. */
  undoRestoreType: { input: { ticket: string }; output: void };
  /** Preview delete type. */
  previewDeleteType: {
    input: { modelId: number };
    output: { ticket: string; name: string; notes: number; cards: number };
  };
  /** Delete type. */
  deleteType: { input: { ticket: string }; output: { canUndo: boolean } };
  /** Undo delete type. */
  undoDeleteType: { input: { ticket: string }; output: void };
  /** Request clone type. */
  cloneType: { input: { modelId: number; name: string }; output: { id: number } };
}
