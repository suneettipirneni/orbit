import { useReducer } from "react";
type State = { expanded: Set<string> };
function reduce(state: State, action: { toggle: string }): State {
  const expanded = new Set(state.expanded);
  if (expanded.has(action.toggle)) expanded.delete(action.toggle);
  else expanded.add(action.toggle);
  return { ...state, expanded };
}

export function useSourceTree() {
  return useReducer(reduce, { expanded: new Set(["decks", "sets"]) });
}
