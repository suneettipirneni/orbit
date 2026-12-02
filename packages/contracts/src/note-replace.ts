export interface ReplaceScope {
  ticket: string;
  notes: number;
  fields: string[];
}
export interface Replacement {
  ticket: string;
  target: "allFields" | "field" | "tags";
  field: string;
  search: string;
  replacement: string;
  regex: boolean;
  matchCase: boolean;
}
export interface ReplaceCommands {
  replaceScope: {
    input: { mode: "cards" | "notes" | "collection"; ids: number[] };
    output: ReplaceScope;
  };
  replaceNotes: { input: Replacement; output: { count: number; canUndo: boolean } };
  undoReplaceNotes: { input: { ticket: string }; output: null };
}
