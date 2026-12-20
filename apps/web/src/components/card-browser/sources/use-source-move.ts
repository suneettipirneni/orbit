import { useButtonAction } from "@orbit/react-hooks";
import { useReducer } from "react";
import { request } from "../../../lib/api";
import type { SourceNode } from "./source-nodes";
interface State {
  /** Failure to report for the current operation. */
  error?: string;
  /** Text to present to the user. */
  message?: string;
  /** Operation available to undo. */
  undo?: { command: "undoTags" | "undoMoveDeckBranches"; ticket: string };
}

export function useSourceMove(refresh: () => void) {
  const { pending: busy, run: execute } = useButtonAction();
  const [state, patch] = useReducer(
    (state: State, update: Partial<State>) => ({ ...state, ...update }),
    {},
  );
  async function run(action: () => Promise<Partial<State>>) {
    return execute(async () => {
      patch({ error: undefined });
      try {
        patch(await action());
        refresh();
      } catch (error) {
        patch({ error: (error as Error).message });
      }
    });
  }
  return {
    ...state,
    busy,
    move(sources: SourceNode[], target: SourceNode) {
      void run(async () => {
        if (sources.every((source) => source.deckId !== undefined)) {
          const plan = await request("previewMoveDeckBranches", {
            deckIds: sources.map((source) => source.deckId!),
            parentId: target.deckId ?? null,
          });
          const result = await request("moveDeckBranches", { ticket: plan.ticket });
          return {
            message:
              result.paths.length === 1
                ? `Moved deck to ${result.paths[0]}.`
                : `Moved ${result.paths.length} deck branches.`,
            undo: result.canUndo
              ? { command: "undoMoveDeckBranches", ticket: plan.ticket }
              : undefined,
          } as Partial<State>;
        }
        if (!sources.length || sources.some((source) => source.term?.kind !== "tag"))
          throw new Error("Choose only decks or only tags for one move.");
        const catalog = await request("tagCatalog", {});
        const parent = target.term?.kind === "tag" ? target.term.value : "";
        const result = await request("changeTagCatalog", {
          ticket: catalog.ticket,
          action: {
            kind: "move",
            names: sources.flatMap((source) =>
              source.term?.kind === "tag" ? [source.term.value] : [],
            ),
            parent,
          },
        });
        return {
          message: `Moved tag branch to ${parent || "the top level"}.`,
          undo: result.undoTicket ? { command: "undoTags", ticket: result.undoTicket } : undefined,
        };
      });
    },
    undoMove() {
      const undo = state.undo;
      if (undo)
        void run(async () => {
          await request(undo.command, { ticket: undo.ticket });
          return { message: "Branch move undone.", undo: undefined };
        });
    },
  };
}
