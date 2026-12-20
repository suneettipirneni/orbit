import type { EditableNote } from "@orbit/contracts";

export interface Draft {
  /** Progress of the current transfer. */
  transfer?: "upload" | "recovery";
  /** Values in display order. */
  values: string[];
  /** Tags attached to the notes. */
  tags: string;
  /** Failure to report for the current operation. */
  error: string;
  /** Whether unsaved work is being discarded. */
  discarding: boolean;
}
type Action =
  | { type: "field"; index: number; value: string }
  | { type: "tags"; value: string }
  | { type: "upload" | "recovery"; busy: boolean }
  | { type: "save" }
  | { type: "failed"; message: string }
  | { type: "discard"; confirm: boolean };
export function initialDraft(note: EditableNote): Draft {
  return {
    values: note.fields.map((field) => field.html),
    tags: note.tags.length ? note.tags.join(" ") + " " : "",
    error: "",
    discarding: false,
  };
}
export function reduceDraft(state: Draft, action: Action): Draft {
  switch (action.type) {
    case "field":
      return {
        ...state,
        values: state.values.map((value, i) => (i === action.index ? action.value : value)),
      };
    case "tags":
      return { ...state, tags: action.value };
    case "upload":
    case "recovery":
      return { ...state, transfer: action.busy ? action.type : undefined };
    case "save":
      return { ...state, error: "" };
    case "failed":
      return { ...state, error: action.message };
    case "discard":
      return { ...state, discarding: action.confirm };
  }
}
