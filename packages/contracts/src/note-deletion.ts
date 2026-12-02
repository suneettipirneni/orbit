export interface DeletePreview {
  ticket: string;
  notes: number;
  cards: number;
  siblings: number;
  sample: { id: number; title: string; type: string; cards: number }[];
}
export interface DeleteCommands {
  previewDeleteNotes: { input: { mode: "notes" | "cards"; ids: number[] }; output: DeletePreview };
  deleteNotes: { input: { ticket: string }; output: { canUndo: boolean } };
  undoDeleteNotes: { input: { ticket: string }; output: void };
}
