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
  name: string;
  front: string;
  back: string;
  frontImage?: string;
  backImage?: string;
  sample: boolean;
  sampleCardId?: number;
}
export interface CatalogType {
  id: number;
  name: string;
  notes: number;
  sampleId: number | null;
  cloze: boolean;
  sort: number;
  fields: { name: string; required: boolean }[];
  templates: CatalogTemplate[];
}
export interface LatexSettings {
  modelId: number;
  revision: string;
  header: string;
  footer: string;
  svg: boolean;
}
export interface CatalogCommands {
  latexSettings: { input: { modelId: number }; output: LatexSettings };
  saveLatexSettings: { input: LatexSettings; output: void };
  catalogSampleFaces: {
    input: { cardIds: number[] };
    output: Pick<CatalogTemplate, "front" | "back" | "frontImage" | "backImage">[];
  };
  typeCatalog: { input: Record<string, never>; output: CatalogType[] };
  createStockType: { input: { kind: StockNoteType; name: string }; output: { id: number } };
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
  restoreType: { input: { ticket: string; kind: StockNoteType }; output: { canUndo: boolean } };
  undoRestoreType: { input: { ticket: string }; output: void };
  previewDeleteType: {
    input: { modelId: number };
    output: { ticket: string; name: string; notes: number; cards: number };
  };
  deleteType: { input: { ticket: string }; output: { canUndo: boolean } };
  undoDeleteType: { input: { ticket: string }; output: void };
  cloneType: { input: { modelId: number; name: string }; output: { id: number } };
}
