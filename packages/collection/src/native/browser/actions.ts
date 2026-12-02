import { changeCards, toggleBrowserCards } from "./card-actions.ts";
import { sidebarCatalog, sidebarSearch } from "./sidebar.ts";
import type { CoreCollection } from "@orbit/anki-core";
import type { Commands, SavedSearchChange, TagSelection } from "@orbit/contracts";
import { config, setConfig } from "../config.ts";
import { cardSelection, selectedNotes } from "./selection.ts";
import { operationTickets, undoStatus, undoTicket, type UndoReceipt } from "../editor/tickets.ts";
import { searchString } from "./search.ts";
import { tagCatalogCommands } from "./tag-catalog.ts";

type Count = { count: number };
function changeSavedSearch(core: CoreCollection, args: SavedSearchChange) {
  const saved = new Map(Object.entries(config<Record<string, string>>(core, "savedFilters", {})));
  const original = args.original;
  if (original && saved.get(original.name) !== original.query)
    throw Error("This saved search changed. Reopen it to load the latest version.");
  if (args.action === "delete") saved.delete(args.original.name);
  else {
    const name = args.name.trim();
    if (!name) throw Error("Enter a name for this search.");
    if (saved.has(name) && original?.name !== name)
      throw Error("A saved search already uses this name.");
    const query =
      searchString(core, args.query, args.scope) ||
      core.invoke<{ val: string }>("BuildSearchString", { parsableText: "" }).val;
    if (original && original.name !== name) saved.delete(original.name);
    saved.set(name, query);
  }
  setConfig(core, "savedFilters", Object.fromEntries(saved), true);
  return null;
}
export function browserActions(core: CoreCollection) {
  const undo = operationTickets<UndoReceipt>("Edit tags");
  const moves = operationTickets<UndoReceipt>("Move deck");
  function editTags(
    input: TagSelection,
    method: "AddNoteTags" | "RemoveNoteTags" | "FindAndReplaceTag",
    options: object,
  ) {
    const noteIds = selectedNotes(core, input);
    const step = undoStatus(core).lastStep;
    const { count: changed } = core.invoke<Count>(method, { ...options, noteIds });
    const next = undoStatus(core);
    return {
      changed,
      ...(changed && step !== next.lastStep
        ? { undoTicket: undo.issue({ undoStatus: next }) }
        : {}),
    };
  }
  return {
    browserSidebarCatalog: () => sidebarCatalog(core),
    browserSidebarSearch: (input: Commands["browserSidebarSearch"]["input"]) =>
      sidebarSearch(core, input),
    ...tagCatalogCommands(core, undo.issue),
    toggleBrowserCards: (args: Commands["toggleBrowserCards"]["input"]) =>
      toggleBrowserCards(core, args),
    changeCards: (args: Commands["changeCards"]["input"]) => changeCards(core, args),
    moveCards(args: Commands["moveCards"]["input"]) {
      let deck;
      try {
        deck = core.invoke<{ normal?: object }>("GetDeck", { did: args.deckId });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ANKI_NOT_FOUND_ERROR") throw error;
      }
      if (!deck?.normal) throw Error("Choose an existing regular deck.");
      const cardIds = cardSelection(core, args.cardIds).map((row) => row.id);
      const step = undoStatus(core).lastStep;
      const moved = core.invoke<Count>("SetDeck", { cardIds, deckId: args.deckId }).count;
      const next = undoStatus(core);
      return {
        moved,
        ...(moved && step !== next.lastStep
          ? { undoTicket: moves.issue({ undoStatus: next }) }
          : {}),
      };
    },
    undoMoveCards: ({ ticket }: Commands["undoMoveCards"]["input"]) =>
      undoTicket(core, moves.get(ticket)),
    changeTags(args: Commands["changeTags"]["input"]) {
      if (typeof args.tags !== "string" || !args.tags.trim() || args.tags.includes("\0"))
        throw Error("Enter at least one tag.");
      if (args.mode !== "add" && args.mode !== "remove") throw Error("Choose Add or Remove.");
      return editTags(args, args.mode === "add" ? "AddNoteTags" : "RemoveNoteTags", {
        tags: args.tags.trim().split(/\s+/).join(" "),
      });
    },
    setNotesMarked(args: Commands["setNotesMarked"]["input"]) {
      if (typeof args.marked !== "boolean")
        throw Error("Choose whether to mark the selected notes.");
      return args.marked
        ? editTags(args, "AddNoteTags", { tags: "marked" })
        : editTags(args, "FindAndReplaceTag", {
            search: "^marked$",
            replacement: "",
            regex: true,
            matchCase: false,
          });
    },
    undoTags: ({ ticket }: Commands["undoTags"]["input"]) => {
      undoTicket(core, undo.get(ticket));
      return null;
    },
    changeSavedSearch: (args: SavedSearchChange) => changeSavedSearch(core, args),
  };
}
