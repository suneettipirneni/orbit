export interface DeletePreview {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Number of notes in the current scope. */
  notes: number;
  /** Number of cards in the current scope. */
  cards: number;
  /** Other cards generated from the same note. */
  siblings: number;
  /** Representative example shown before applying the change. */
  sample: { id: number; title: string; type: string; cards: number }[];
}
export interface DeleteCommands {
  /** Preview delete notes. */
  previewDeleteNotes: { input: { mode: "notes" | "cards"; ids: number[] }; output: DeletePreview };
  /** Delete notes. */
  deleteNotes: { input: { ticket: string }; output: { canUndo: boolean } };
  /** Undo delete notes. */
  undoDeleteNotes: { input: { ticket: string }; output: void };
}
