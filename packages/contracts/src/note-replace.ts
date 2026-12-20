export interface ReplaceScope {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Number of notes in the current scope. */
  notes: number;
  /** Note fields in schema order. */
  fields: string[];
}
export interface Replacement {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Destination of the current operation. */
  target: "allFields" | "field" | "tags";
  /** Field to display or modify. */
  field: string;
  /** Search expression used to narrow the results. */
  search: string;
  /** Text substituted for each match. */
  replacement: string;
  /** Treat the search text as a regular expression. */
  regex: boolean;
  /** Require matching letter case. */
  matchCase: boolean;
}
export interface ReplaceCommands {
  /** Replace scope. */
  replaceScope: {
    input: { mode: "cards" | "notes" | "collection"; ids: number[] };
    output: ReplaceScope;
  };
  /** Replace notes. */
  replaceNotes: { input: Replacement; output: { count: number; canUndo: boolean } };
  /** Undo replace notes. */
  undoReplaceNotes: { input: { ticket: string }; output: null };
}
