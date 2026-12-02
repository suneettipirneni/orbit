export interface TypeChangeScope {
  ticket: string;
  sourceId: number;
  sourceName: string;
  notes: number;
  cards: number;
  siblings: number;
  types: { id: number; name: string }[];
}
export interface TypeMapping {
  ticket: string;
  fields: string[];
  sources: string[];
  templates: string[];
  oldTemplates: string[];
  fieldsMap: number[];
  cardsMap: number[];
  cardCounts: number[];
  cloze: boolean;
}
export interface TypeConversion {
  ticket: string;
  fields: number[];
  cards: number[];
}
export interface TypeChangeCommands {
  noteTypeChangeScope: {
    input: { mode: "cards" | "notes"; ids: number[] };
    output: TypeChangeScope;
  };
  noteTypeMapping: { input: { ticket: string; targetId: number }; output: TypeMapping };
  convertNoteType: { input: TypeConversion; output: { canUndo: boolean } };
  undoTypeConversion: { input: { ticket: string }; output: void };
}
