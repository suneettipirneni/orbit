import type { BrowserToggle } from "./browser-toggle.ts";
import type { StudyClock } from "./filtered-deck.ts";
import type { SavedSearchChange } from "./saved-search.ts";
import type { CardInfo } from "./card-info.ts";
import type { CardFields } from "./note-editor.ts";

export const cardScopes = ["all", "due", "new", "suspended", "buried", "marked"] as const;
export type CardScope = (typeof cardScopes)[number];
export const cardSortColumns = [
  "due",
  "deck",
  "noteType",
  "template",
  "intervalDays",
  "reviews",
  "lapses",
  "tags",
  "noteFld",
  "noteCrt",
  "cardMod",
  "noteMod",
  "cardEase",
  "originalPosition",
  "difficulty",
  "stability",
  "retrievability",
] as const;
export type CardSortColumn = (typeof cardSortColumns)[number];
export const noteSortColumns = [
  "noteFld",
  "noteType",
  "template",
  "tags",
  "noteCrt",
  "noteMod",
  "cardMod",
  "reviews",
  "lapses",
  "deck",
  "due",
  "cardEase",
  "intervalDays",
  "originalPosition",
] as const satisfies readonly CardSortColumn[];
export type NoteSortColumn = (typeof noteSortColumns)[number];
export type NoteColumnKey =
  | NoteSortColumn
  | "question"
  | "answer"
  | "stability"
  | "difficulty"
  | "retrievability";
export type CardSort = { column: CardSortColumn; direction: "asc" | "desc" };
export interface BrowserCard extends Pick<CardFields, "dueDate" | "duePosition"> {
  id: number;
  noteId: number;
  flag: number;
  tags: string[];
  intervalDays: number;
  reviews: number;
  lapses: number;
  question: string;
  deck: string;
  template: string;
  noteType: string;
  state: string;
}
export interface BrowserNote {
  id: number;
  title: string;
  noteType: string;
  cardCount: number;
  tags: string[];
}
export interface BrowserPage<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface PreviewSearch {
  mode?: "cards" | "notes";
  query: string;
  scope: CardScope;
  sort?: CardSort;
  checked?: number[];
}
export interface PreviewCursor {
  token: string;
  index: number;
  total: number;
}
export interface PreviewLocation {
  cardId: number;
  search: PreviewSearch;
}
export interface BrowserTextAppearance {
  fontFamily?: string;
  fontSize?: number;
  sortFieldRtl?: boolean;
}
export interface BrowserCardRow extends BrowserCard {
  appearance?: BrowserTextAppearance;
  answer?: string;
  noteFld: string;
  retrievability: number | null;
}
export interface CardGridRow extends BrowserCardRow {
  cardMod: number;
  noteMod: number;
  cardEase: number | null;
  originalPosition: number | null;
  difficulty: number | null;
  stability: number | null;
}
export type CardGridSourceRow = Pick<
  BrowserCardRow,
  "id" | "question" | "answer" | "noteFld" | "template" | "retrievability" | "appearance"
>;
export type CardGridSource = BrowserPage<CardGridSourceRow> & {
  clock: StudyClock;
  missingDeck: string;
};
export type CardResults = BrowserPage<BrowserCardRow>;
export type CardGridResults = BrowserPage<CardGridRow>;
export interface NoteGridSourceRow extends BrowserNote {
  appearance?: BrowserTextAppearance;
  question?: string;
  answer?: string;
  retrievability?: number | null;
}
export interface NoteGridSource extends BrowserPage<NoteGridSourceRow> {
  today: number;
  now: number;
}
export interface NoteGridRow extends NoteGridSourceRow {
  deck: string;
  due: number | null;
  cardEase: number | null;
  intervalDays: number | null;
  originalPosition: number | null;
  stability: number | null;
  difficulty: number | null;
  noteMod: number;
  cardMod: number | null;
  reviews: number;
  lapses: number;
}
export type NoteGridResults = BrowserPage<NoteGridRow>;
export type NoteResults = BrowserPage<BrowserNote>;
export interface NoteDetails {
  fields: CardFields["fields"];
  tags: string[];
  cards: Omit<BrowserCard, "question" | "noteId" | "dueDate" | "duePosition" | "tags">[];
}

export interface MoveDestination {
  id: number;
  path: string;
  count: number;
}
export const schedulingActions = ["suspend", "unsuspend", "bury", "unbury"] as const;
export type SchedulingAction = (typeof schedulingActions)[number];
export type CardAction = { action: SchedulingAction } | { action: "flag"; flag: number };
export type TagSelection = { cardIds: number[] } | { noteIds: number[] };
export type TagMode = "add" | "remove";
export interface BatchTagSummary {
  notes: number;
  cards: number;
  tags: { name: string; notes: number }[];
}

export interface BrowserSelection {
  noteIds: number[];
  cardIds: number[];
  firstCardIds: number[];
}

export interface BrowserCommands {
  browserSearchHistory: { input: { profile: string; query?: string }; output: string[] };
  changeSavedSearch: { input: SavedSearchChange; output: null };
  undoTags: { input: { ticket: string }; output: null };
  browserSelection: { input: TagSelection; output: BrowserSelection };
  batchTagSummary: { input: TagSelection; output: BatchTagSummary };
  setNotesMarked: {
    input: TagSelection & { marked: boolean };
    output: { changed: number; undoTicket?: string };
  };
  changeTags: {
    input: TagSelection & { mode: TagMode; tags: string };
    output: { changed: number; undoTicket?: string };
  };
  toggleBrowserCards: { input: BrowserToggle; output: { changed: number } };
  changeCards: { input: { cardIds: number[] } & CardAction; output: { changed: number } };
  browserFilterValues: {
    input: { field: import("./search.ts").CollectionField };
    output: string[];
  };
  moveDestinations: { input: Record<string, never>; output: MoveDestination[] };
  moveCards: {
    input: { cardIds: number[]; deckId: number };
    output: { moved: number; undoTicket?: string };
  };
  undoMoveCards: { input: { ticket: string }; output: null };
  browseCards: {
    input: {
      pageSize?: number;
      query: string;
      scope: CardScope;
      page: number;
      includeAnswer?: boolean;
      includeRetrievability?: boolean;
      sort?: CardSort;
      dueOrder?: "asc" | "desc";
    };
    output: CardResults;
  };
  cardGridSource: { input: BrowserCommands["browseCards"]["input"]; output: CardGridSource };
  browseCardGrid: {
    input: Omit<BrowserCommands["browseCards"]["input"], "pageSize">;
    output: CardGridResults;
  };
  browserMatchIds: {
    input: {
      mode: "cards" | "notes";
      query: string;
      scope: CardScope;
      order?: { sort?: CardSort };
    };
    output: number[];
  };
  browserRowRange: {
    input: Omit<BrowserCommands["browserMatchIds"]["input"], "order"> & {
      sort?: CardSort;
      anchorId: number;
      targetId: number;
    };
    output: number[];
  };
  noteGridSource: {
    input: BrowserCommands["browseNotes"]["input"] & {
      includeFaces?: boolean;
      includeRetrievability?: boolean;
    };
    output: NoteGridSource;
  };
  browseNoteGrid: { input: BrowserCommands["noteGridSource"]["input"]; output: NoteGridResults };
  browseNotes: {
    input: Omit<
      BrowserCommands["browseCards"]["input"],
      "dueOrder" | "includeAnswer" | "includeRetrievability" | "pageSize"
    >;
    output: NoteResults;
  };
  noteDetails: { input: { noteId: number }; output: NoteDetails };
  cardInspector: {
    input: { cardId: number };
    output: Pick<
      CardInfo,
      | "question"
      | "fields"
      | "questionMedia"
      | "answerMedia"
      | "tags"
      | "reviews"
      | "lapses"
      | "intervalDays"
      | "log"
    > & { logCount: number };
  };
  cardInfo: { input: { cardId: number }; output: CardInfo };
  previewCard: {
    input: { cardId: number; search?: PreviewSearch; follow?: boolean };
    output: null;
  };
  previewPreferences: { input: Record<string, never>; output: { backOnly: boolean } };
  setPreviewBackOnly: { input: { enabled: boolean }; output: null };
  previewCardIds: { input: PreviewSearch; output: number[] };
  previewAt: { input: { token: string; index: number }; output: number };
}
