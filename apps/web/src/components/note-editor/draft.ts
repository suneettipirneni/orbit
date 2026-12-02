import type { EditableNote } from "@orbit/contracts";

export interface Draft {
  uploading: boolean;
  pinning: boolean;
  values: string[];
  tags: string;
  saving: boolean;
  error: string;
  discarding: boolean;
}
type Action =
  | { type: "field"; index: number; value: string }
  | { type: "tags"; value: string }
  | { type: "upload" | "pin"; busy: boolean }
  | { type: "save" }
  | { type: "failed"; message: string }
  | { type: "discard"; confirm: boolean };
export function initialDraft(note: EditableNote): Draft {
  return {
    values: note.fields.map((field) => field.html),
    tags: note.tags.length ? note.tags.join(" ") + " " : "",
    uploading: false,
    pinning: false,
    saving: false,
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
    case "pin":
      return { ...state, pinning: action.busy };
    case "upload":
      return { ...state, uploading: action.busy };
    case "save":
      return { ...state, saving: true, error: "" };
    case "failed":
      return { ...state, saving: false, error: action.message };
    case "discard":
      return { ...state, discarding: action.confirm };
  }
}
