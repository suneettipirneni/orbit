import type { Commands } from "@orbit/contracts";

export type Snapshot = { values: string[]; tags: string };
type NextDraft = Commands["createNextNote"]["output"];

export interface EntryControls {
  /** Whether the copy operation is in progress. */
  copying: boolean;
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Number of items represented by this entry. */
  count: number;
  /** Keep the editor open for another note. */
  keepAdding: boolean;
  /** Reference value used for comparison. */
  baseline: Snapshot;
  /** Switches the current selection or visibility. */
  toggle: (checked: boolean) => void;
  /** Supplies the next draft after saving. */
  continued: (next: NextDraft) => void;
  /** Toggles whether the item stays pinned. */
  pin: (name: string, pinned: boolean, signal: AbortSignal) => Promise<void>;
}

export interface Session {
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Number of items represented by this entry. */
  count: number;
  /** Keep the editor open for another note. */
  keepAdding: boolean;
  /** Unsaved changes grouped by item. */
  drafts: Record<number, Snapshot>;
  /** Original snapshots used to detect edits. */
  baselines: Record<number, Snapshot>;
  /** Field values retained between notes by model. */
  pins: Record<number, Record<string, boolean>>;
}
type Action =
  | { kind: "deck" | "model"; id: number }
  | { kind: "stash"; snapshot?: Snapshot }
  | { kind: "toggle"; checked: boolean }
  | { kind: "pin"; modelId: number; name: string; pinned: boolean }
  | { kind: "next"; draft: NextDraft };

export function entryReducer(state: Session, action: Action): Session {
  switch (action.kind) {
    case "deck":
      return { ...state, deckId: action.id };
    case "model":
      return { ...state, modelId: action.id };
    case "toggle":
      return { ...state, keepAdding: action.checked };
    case "pin":
      return {
        ...state,
        pins: {
          ...state.pins,
          [action.modelId]: { ...state.pins[action.modelId], [action.name]: action.pinned },
        },
      };
    case "stash":
    case "next": {
      const drafts = { ...state.drafts };
      delete drafts[state.modelId];
      if (action.kind === "stash") {
        if (action.snapshot) drafts[state.modelId] = action.snapshot;
        return { ...state, drafts };
      }
      const { guid, values, tags } = action.draft;
      return {
        ...state,
        guid,
        count: state.count + 1,
        drafts,
        baselines: { ...state.baselines, [state.modelId]: { values, tags: tags.join(" ") } },
      };
    }
  }
}
