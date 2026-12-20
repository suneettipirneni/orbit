import { useButtonAction } from "@orbit/react-hooks";
import { useReducer } from "react";
import type { PreviewCursor } from "@orbit/contracts";
import { request } from "../../lib/api";

export function readPreviewCursor(params: URLSearchParams): PreviewCursor | undefined {
  const token = params.get("set");
  const index = Number(params.get("index"));
  const total = Number(params.get("total"));
  if (
    !token ||
    !Number.isSafeInteger(index) ||
    !Number.isSafeInteger(total) ||
    index < 0 ||
    index >= total
  )
    return;
  return { token, index, total };
}

interface State {
  /** Identifier of the card shown in the preview. */
  id: number;
  /** Zero-based position in the containing list. */
  index: number;
  /** Which side to display. */
  side: "question" | "answer";
  /** Answer text entered by the learner. */
  typed: string;
  /** Failure to report for the current operation. */
  error: string;
}
type Action =
  | { type: "front" }
  | { type: "answer"; typed: string }
  | { type: "loaded"; id: number; index: number }
  | { type: "error"; message: string };

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "loaded":
      return {
        id: action.id,
        index: action.index,
        side: "question",
        typed: "",
        error: "",
      };
    case "front":
      return { ...state, side: "question", typed: "" };
    case "answer":
      return { ...state, side: "answer", typed: action.typed };
    case "error":
      return { ...state, error: action.message };
  }
}

export function usePreviewNavigation(cardId: number, cursor?: PreviewCursor) {
  const { pending: moving, run } = useButtonAction();
  const [state, dispatch] = useReducer(reduce, {
    id: cardId,
    index: cursor?.index ?? 0,
    side: "question",
    typed: "",
    error: "",
  });
  async function move(direction: number) {
    const index = state.index + direction;
    if (!cursor || index < 0 || index >= cursor.total) return;
    return run(async (signal) => {
      try {
        const id = await request("previewAt", { token: cursor.token, index }, signal);
        dispatch({ type: "loaded", id, index });
      } catch (error) {
        if (!signal.aborted) dispatch({ type: "error", message: (error as Error).message });
      }
    });
  }
  return { state: { ...state, moving }, dispatch, move };
}
