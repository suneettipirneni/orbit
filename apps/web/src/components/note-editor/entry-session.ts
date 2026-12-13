import type { Commands } from "@orbit/contracts";

export type Snapshot = { values: string[]; tags: string };
export type NextDraft = Commands["createNextNote"]["output"];

export interface EntryControls {
  copying: boolean;
  guid: string;
  count: number;
  keepAdding: boolean;
  baseline: Snapshot;
  toggle: (checked: boolean) => void;
  continued: (next: NextDraft) => void;
  pin: (name: string, pinned: boolean, signal: AbortSignal) => Promise<void>;
}

export interface Session {
  guid: string;
  modelId: number;
  deckId: number;
  count: number;
  keepAdding: boolean;
  drafts: Record<number, Snapshot>;
  baselines: Record<number, Snapshot>;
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
