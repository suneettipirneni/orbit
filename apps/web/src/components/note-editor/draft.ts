import type { EditableNote } from "@orbit/contracts";

export interface Draft {
  uploading: boolean;
  values: string[];
  tags: string;
  error: string;
  discarding: boolean;
}
type Action =
  | { type: "field"; index: number; value: string }
  | { type: "tags"; value: string }
  | { type: "upload"; busy: boolean }
  | { type: "save" }
  | { type: "failed"; message: string }
  | { type: "discard"; confirm: boolean };
export function initialDraft(note: EditableNote): Draft {
  return {
    values: note.fields.map((field) => field.html),
    tags: note.tags.length ? note.tags.join(" ") + " " : "",
    uploading: false,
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
      return { ...state, uploading: action.busy };
    case "save":
      return { ...state, error: "" };
    case "failed":
      return { ...state, error: action.message };
    case "discard":
      return { ...state, discarding: action.confirm };
  }
}
