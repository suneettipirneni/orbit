import type { ScheduleChange, TagMode } from "@orbit/contracts";
export type Undo = {
  command:
    | "undoTags"
    | "undoMoveCards"
    | "undoSchedule"
    | "undoDeleteNotes"
    | "undoReplaceNotes"
    | "undoTypeConversion";
  ticket: string;
  message: string;
};
type Panel = "move" | "tags" | "schedule" | "delete" | "replace" | "type";
type State = {
  anchor?: number;
  ids: Set<number>;
  matchesRevision?: number;
  panel?: Panel;
  scheduleAction?: ScheduleChange["action"];
  tagMode?: TagMode;
  undo?: Undo;
  saving: boolean;
  error: string;
  notice: string;
};
export const empty: State = {
  ids: new Set(),
  panel: undefined,
  saving: false,
  error: "",
  notice: "",
};
type Action =
  | { type: "contextRow"; id: number }
  | { type: "check"; ids: number[]; checked: boolean; anchor?: number }
  | { type: "rangeReady"; ids: number[]; checked: boolean; anchor: number }
  | { type: "matches"; ids: number[]; revision: number; emptyMessage?: string }
  | { type: "open"; panel: Panel; scheduleAction?: ScheduleChange["action"]; tagMode?: TagMode }
  | { type: "close" | "clear" | "submit" }
  | { type: "saved" | "failed"; message: string; undo?: Undo; keepSelection?: boolean };

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "contextRow":
      if (state.saving) return state;
      return state.ids.has(action.id)
        ? { ...state, panel: undefined }
        : { ...empty, ids: new Set([action.id]), anchor: action.id };
    case "rangeReady":
    case "check": {
      if (
        action.type === "rangeReady"
          ? !state.saving || state.anchor !== action.anchor
          : state.saving
      )
        return state;
      const ids = new Set(state.ids);
      for (const id of action.ids) {
        if (action.checked) ids.add(id);
        else ids.delete(id);
      }
      return { ...empty, ids, anchor: action.anchor, panel: ids.size ? state.panel : undefined };
    }
    case "matches":
      return {
        ...empty,
        ids: new Set(action.ids),
        matchesRevision: action.revision,
        notice: action.ids.length ? "" : (action.emptyMessage ?? "No matches remain."),
      };
    case "clear":
      return state.saving ? state : empty;
    case "open":
      return {
        ...state,
        panel: action.panel,
        scheduleAction: action.scheduleAction,
        tagMode: action.tagMode,
        error: "",
      };
    case "close":
      return state.saving ? state : { ...state, panel: undefined, error: "" };
    case "submit":
      return { ...state, saving: true, error: "" };
    case "saved":
      return {
        ...empty,
        ids: action.keepSelection ? state.ids : empty.ids,
        anchor: action.keepSelection ? state.anchor : undefined,
        notice: action.message,
        undo: action.undo,
      };
    case "failed":
      return { ...state, saving: false, error: action.message };
  }
}
