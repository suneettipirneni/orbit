export interface TypeChangeScope {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Identifier of the source. */
  sourceId: number;
  /** Name of the original note type. */
  sourceName: string;
  /** Number of notes in the current scope. */
  notes: number;
  /** Number of cards in the current scope. */
  cards: number;
  /** Other cards generated from the same note. */
  siblings: number;
  /** Supported note types in the current scope. */
  types: { id: number; name: string }[];
}
export interface TypeMapping {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Note fields in schema order. */
  fields: string[];
  /** Available sources for the mapping. */
  sources: string[];
  /** Templates included in this type mapping. */
  templates: string[];
  /** Templates present before conversion. */
  oldTemplates: string[];
  /** Field correspondence between source and destination note types. */
  fieldsMap: number[];
  /** Template correspondence between source and destination note types. */
  cardsMap: number[];
  /** Card totals grouped by category. */
  cardCounts: number[];
  /** Whether this note type uses cloze deletions. */
  cloze: boolean;
}
export interface TypeConversion {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Mapping from source positions to destination fields. */
  fields: number[];
  /** Card identifiers in the selected scope. */
  cards: number[];
}
export interface TypeChangeCommands {
  /** Request note type change scope. */
  noteTypeChangeScope: {
    input: { mode: "cards" | "notes"; ids: number[] };
    output: TypeChangeScope;
  };
  /** Request note type mapping. */
  noteTypeMapping: { input: { ticket: string; targetId: number }; output: TypeMapping };
  /** Convert note type. */
  convertNoteType: { input: TypeConversion; output: { canUndo: boolean } };
  /** Undo type conversion. */
  undoTypeConversion: { input: { ticket: string }; output: void };
}
