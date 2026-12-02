import { useState } from "react";

export function useMaskTextDraft(source: string) {
  const [state, setState] = useState({ source, draft: source });
  // External undo/redo replaces the draft; invalid local edits keep the saved source intact.
  if (state.source !== source) setState({ source, draft: source });
  const draft = state.source === source ? state.draft : source;
  const error = !draft.trim()
    ? "Enter label text."
    : draft.includes("}}")
      ? "Anki reserves }} for the end of a mask. Remove this sequence from the label."
      : undefined;
  return { draft, setDraft: (draft: string) => setState({ source, draft }), error };
}
