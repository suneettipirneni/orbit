import { useButtonAction } from "@orbit/react-hooks";
import type { Commands, Replacement, TypeConversion } from "@orbit/contracts";
import { useSelectionCards } from "./use-selection-cards";
import type { BrowserMode } from "./use-card-search";
import { startTransition, useReducer } from "react";
import { request } from "../../lib/api";
import type {
  MoveDestination,
  CardAction,
  TagMode,
  ScheduleChange,
  DeletePreview,
  PreviewSearch,
} from "@orbit/contracts";

import { reduce, empty, type Undo } from "./batch-state";
export function count(value: number, noun: string) {
  return value.toLocaleString() + " " + noun + (value === 1 ? "" : "s");
}
export function useCardBatch(onChanged: () => void, mode: BrowserMode, revision: number) {
  const { pending: saving, run: execute } = useButtonAction();
  const [state, dispatch] = useReducer(reduce, empty);
  const selection = useSelectionCards(mode, state.ids, revision);
  function select(operation: (signal: AbortSignal) => Promise<void>) {
    return execute(async (signal) => {
      dispatch({ type: "submit" });
      try {
        await operation(signal);
      } catch (error) {
        if (!signal.aborted) dispatch({ type: "failed", message: (error as Error).message });
      }
    });
  }
  function preview(search: PreviewSearch) {
    const checked = mode === "notes" ? (selection.first ?? []) : [...state.ids];
    if (!checked.length) return;
    return execute((signal) =>
      request(
        "previewCard",
        {
          cardId: checked[0],
          search:
            mode === "notes"
              ? { ...search, mode: "notes", checked: [...state.ids] }
              : { ...search, checked },
        },
        signal,
      ).catch((error: Error) => dispatch({ type: "failed", message: error.message })),
    );
  }
  async function run(
    operation: (
      ids: number[],
      signal: AbortSignal,
    ) => Promise<string | { message: string; undo?: Undo }>,
    inspectedNote?: number,
    keepSelection = false,
  ) {
    if (!inspectedNote && !state.ids.size && state.panel !== "replace") return;
    return execute(async (signal) => {
      dispatch({ type: "submit" });
      try {
        const message = await operation(inspectedNote ? [inspectedNote] : [...state.ids], signal);
        // After await, rejoin the action transition so the result becomes
        // visible in the same commit that re-enables the grid.
        startTransition(() => {
          dispatch({
            type: "saved",
            keepSelection: keepSelection || !!inspectedNote,
            ...(typeof message === "string" ? { message } : message),
          });
          onChanged();
        });
      } catch (reason) {
        dispatch({
          type: "failed",
          message: reason instanceof Error ? reason.message : "Could not update the selection.",
        });
      }
    });
  }
  async function selectMatches(
    search: Commands["browserMatchIds"]["input"],
    revision: number,
    invert = false,
  ) {
    return select(async (signal) => {
      const ids = await request("browserMatchIds", search, signal);
      startTransition(() =>
        dispatch({
          type: "matches",
          ids: invert ? ids.filter((id) => !state.ids.has(id)) : ids,
          revision,
          emptyMessage: invert && ids.length ? "Selection cleared." : undefined,
        }),
      );
    });
  }
  function move(deck: Pick<MoveDestination, "id" | "path">, dragged?: number[]) {
    if (!dragged?.length && !selection.cards?.size) return;
    return run(
      async (_ids, signal) => {
        const cardIds = dragged
          ? mode === "notes"
            ? (await request("browserSelection", { noteIds: dragged }, signal)).cardIds
            : dragged
          : [...selection.cards!];
        const { moved, undoTicket } = await request(
          "moveCards",
          { cardIds, deckId: deck.id },
          signal,
        );
        return {
          message: moved
            ? `Moved ${moved} ${moved === 1 ? "card" : "cards"} to ${deck.path}.`
            : `Selected cards are already in ${deck.path}.`,
          undo: undoTicket
            ? { command: "undoMoveCards", ticket: undoTicket, message: "Deck move undone." }
            : undefined,
        };
      },
      dragged?.[0],
      !!dragged,
    );
  }
  function change(action: CardAction) {
    dispatch({ type: "close" });
    if (!selection.cards?.size) return;
    const cardIds = [...selection.cards];
    return run(async (_ids, signal) => {
      const { changed } = await request("changeCards", { cardIds, ...action }, signal);
      if (!changed) return "No cards changed.";
      const quantity = changed + (changed === 1 ? " card" : " cards");
      if (action.action === "flag")
        return action.flag ? "Flagged " + quantity + "." : "Cleared flags on " + quantity + ".";
      const verbs = {
        suspend: "Suspended",
        unsuspend: "Unsuspended",
        bury: "Buried",
        unbury: "Unburied",
      };
      return verbs[action.action] + " " + quantity + ".";
    });
  }
  function toggle(
    action: { action: "suspend" | "bury" | "mark" } | { action: "flag"; flag: number },
    current?: number,
  ) {
    const ids = state.ids.size ? [...state.ids] : current ? [current] : [];
    const currentId = current && ids.includes(current) ? current : ids[0];
    if (!currentId) return;
    return run(
      async (_ids, signal) => {
        const { changed } = await request(
          "toggleBrowserCards",
          {
            mode,
            ids,
            currentId,
            ...action,
          },
          signal,
        );
        const subject = action.action === "mark" ? "note" : "card";
        return changed ? "Updated " + count(changed, subject) + "." : `No ${subject}s changed.`;
      },
      state.ids.size ? undefined : currentId,
      true,
    );
  }
  function tag(browserMode: "cards" | "notes", mode: TagMode, tags: string) {
    return run(async (ids, signal) => {
      const selection = browserMode === "notes" ? { noteIds: ids } : { cardIds: ids };
      const { changed, undoTicket } = await request(
        "changeTags",
        { ...selection, mode, tags },
        signal,
      );
      if (!changed) return "No notes changed.";
      return {
        message: "Updated tags on " + count(changed, "note") + ".",
        undo: undoTicket
          ? { command: "undoTags", ticket: undoTicket, message: "Tag change undone." }
          : undefined,
      };
    });
  }
  function schedule(ticket: string, change: ScheduleChange) {
    return run(async (_ids, signal) => {
      const result = await request("scheduleCards", { ticket, change }, signal);
      const quantity = result.count + (result.count === 1 ? " card" : " cards");
      const messages = {
        due: "Set due date for " + quantity + ".",
        reset: "Reset " + quantity + " to new.",
        reposition: "Repositioned " + quantity + ".",
        grade: "Graded " + quantity + (change.action === "grade" ? " " + change.rating : "") + ".",
      };
      return {
        message: messages[change.action],
        undo: result.canUndo
          ? { command: "undoSchedule", ticket, message: "Scheduling change undone." }
          : undefined,
      };
    });
  }
  function mark(mode: "cards" | "notes", marked: boolean, inspectedNote?: number) {
    return run(async (ids, signal) => {
      const selection = mode === "notes" ? { noteIds: ids } : { cardIds: ids };
      const { changed, undoTicket } = await request(
        "setNotesMarked",
        { ...selection, marked },
        signal,
      );
      return {
        message: changed
          ? (marked ? "Marked " : "Unmarked ") + count(changed, "note") + "."
          : "No notes changed.",
        undo: undoTicket
          ? { command: "undoTags", ticket: undoTicket, message: "Note marks restored." }
          : undefined,
      };
    }, inspectedNote);
  }
  function convertType(draft: TypeConversion, notes: number, destination: string) {
    return run(async (_ids, signal) => {
      const { canUndo } = await request("convertNoteType", draft, signal);
      return {
        message: "Changed " + count(notes, "note") + " to " + destination + ".",
        undo: canUndo
          ? {
              command: "undoTypeConversion",
              ticket: draft.ticket,
              message: "Note type change undone.",
            }
          : undefined,
      };
    });
  }
  function deleteNotes(preview: DeletePreview) {
    return run(async (_ids, signal) => {
      const { canUndo } = await request("deleteNotes", { ticket: preview.ticket }, signal);
      return {
        message:
          "Deleted " + count(preview.notes, "note") + " and " + count(preview.cards, "card") + ".",
        undo: canUndo
          ? {
              command: "undoDeleteNotes",
              ticket: preview.ticket,
              message:
                "Restored " +
                count(preview.notes, "note") +
                " and " +
                count(preview.cards, "card") +
                ".",
            }
          : undefined,
      };
    });
  }
  function replaceNotes(draft: Replacement) {
    return run(async (_ids, signal) => {
      const { count: changed, canUndo } = await request("replaceNotes", draft, signal);
      return {
        message: changed ? "Updated " + count(changed, "note") + "." : "No notes changed.",
        undo: canUndo
          ? {
              command: "undoReplaceNotes",
              ticket: draft.ticket,
              message: "Find and replace undone.",
            }
          : undefined,
      };
    });
  }
  async function undoChange() {
    const undo = state.undo;
    if (!undo) return;
    return execute(async (signal) => {
      dispatch({ type: "submit" });
      try {
        await request(undo.command, { ticket: undo.ticket }, signal);
        startTransition(() => {
          dispatch({ type: "saved", message: undo.message });
          onChanged();
        });
      } catch (e) {
        dispatch({ type: "failed", message: (e as Error).message });
      }
    });
  }
  return {
    ...state,
    saving,
    select,
    cardIds: selection.cards,
    preview,
    cardError: selection.error,
    dispatch(action: Parameters<typeof dispatch>[0]) {
      if (!saving) dispatch(action);
    },
    selectMatches,
    move,
    change,
    toggle,
    tag,
    mark,
    schedule,
    convertType,
    deleteNotes,
    replaceNotes,
    undoChange,
  };
}
export type CardBatch = ReturnType<typeof useCardBatch>;
