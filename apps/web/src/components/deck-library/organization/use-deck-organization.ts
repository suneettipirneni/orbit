import { useButtonAction } from "@orbit/react-hooks";
import { useReducer } from "react";
import { request } from "../../../lib/api";

type Receipt = { message: string; ticket?: string; originalPath?: string; deletion?: boolean };
interface State {
  /** Item whose value is being edited. */
  editing?: number;
  /** Latest result for deck organization. */
  result?: Receipt;
  /** Failure to report for the current operation. */
  error: string;
}
const initial: State = { error: "" };

export function useDeckOrganization(refresh: () => void, reveal: (path: string) => void) {
  const { pending: busy, run: execute } = useButtonAction();
  const [state, patch] = useReducer(
    (current: State, update: Partial<State>) => ({ ...current, ...update }),
    initial,
  );
  async function undo() {
    const { result } = state;
    const ticket = result?.ticket;
    if (!ticket) return;
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        await request(
          result.deletion ? "undoDeleteDeck" : "undoOrganizeDeck",
          {
            ticket,
          },
          signal,
        );
        if (result.originalPath) reveal(result.originalPath);
        patch({
          result: {
            message: result.deletion
              ? "Restored " + result.originalPath + "."
              : "Deck change undone.",
          },
        });
        refresh();
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return {
    ...state,
    busy,
    undo,
    open: (id: number) => patch({ editing: id, result: undefined, error: "" }),
    close: () => patch({ editing: undefined }),
    deleted: (path: string, cleared: boolean, ticket?: string) => {
      patch({
        editing: undefined,
        result: {
          message: (cleared ? "Cleared " : "Deleted ") + path + ".",
          ticket,
          originalPath: path,
          deletion: true,
        },
        error: "",
      });
      refresh();
    },
    saved: (path: string, originalPath: string, ticket?: string) => {
      reveal(path);
      patch({
        editing: undefined,
        result: { message: "Saved " + path + ".", ticket, originalPath },
        error: "",
      });
      refresh();
    },
  };
}
