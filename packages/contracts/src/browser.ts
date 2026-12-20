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
  /** Identifier for this browser card. */
  id: number;
  /** Identifier of the underlying note. */
  noteId: number;
  /** Card flag used to mark this entry. */
  flag: number;
  /** Tags included in this browser card. */
  tags: string[];
  /** Scheduled review interval in days. */
  intervalDays: number;
  /** Number of reviews in the current scope. */
  reviews: number;
  /** Number of times a review returned to learning. */
  lapses: number;
  /** Content for the question side of the card. */
  question: string;
  /** Deck name or path in the collection. */
  deck: string;
  /** Card template used for rendering. */
  template: string;
  /** Name of the note type used for these fields. */
  noteType: string;
  /** Current state of the browser card. */
  state: string;
}
export interface BrowserNote {
  /** Identifier for this browser note. */
  id: number;
  /** Heading shown to the user. */
  title: string;
  /** Name of the note type used for these fields. */
  noteType: string;
  /** Number of cards associated with this entry. */
  cardCount: number;
  /** Tags included in this browser note. */
  tags: string[];
}
export interface BrowserPage<T> {
  /** Rows in display order. */
  rows: T[];
  /** Total number of matching items. */
  total: number;
  /** Zero-based page to read or display. */
  page: number;
  /** Maximum number of entries per page. */
  pageSize: number;
}
export interface PreviewSearch {
  /** Determines how to interpret the current input. */
  mode?: "cards" | "notes";
  /** Search expression used to select matching records. */
  query: string;
  /** Restricts which records the operation can affect. */
  scope: CardScope;
  /** Ordering applied to the result set. */
  sort?: CardSort;
  /** Items checked for the next action. */
  checked?: number[];
}
export interface PreviewCursor {
  /** Opaque value identifying the current operation. */
  token: string;
  /** Zero-based position in the containing list. */
  index: number;
  /** Total number of matching items. */
  total: number;
}
export interface PreviewLocation {
  /** Identifier of the card in the collection. */
  cardId: number;
  /** Search expression used to narrow the results. */
  search: PreviewSearch;
}
export interface BrowserTextAppearance {
  /** Typeface used for the displayed text. */
  fontFamily?: string;
  /** Size of the displayed text. */
  fontSize?: number;
  /** Display the sort field right to left. */
  sortFieldRtl?: boolean;
}
export interface BrowserCardRow extends BrowserCard {
  /** Text formatting applied to the browser row. */
  appearance?: BrowserTextAppearance;
  /** Content for the answer side of the card. */
  answer?: string;
  /** Note field selected for the browser column. */
  noteFld: string;
  /** Estimated probability of recalling the card. */
  retrievability: number | null;
}
export interface CardGridRow extends BrowserCardRow {
  /** Last modification time of the card. */
  cardMod: number;
  /** Last modification time of the underlying note. */
  noteMod: number;
  /** Ease factor used by the legacy scheduler. */
  cardEase: number | null;
  /** Original position in the new card queue. */
  originalPosition: number | null;
  /** FSRS estimate of how difficult the card is to remember. */
  difficulty: number | null;
  /** FSRS memory stability in days. */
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
  /** Text formatting applied to the browser row. */
  appearance?: BrowserTextAppearance;
  /** Content for the question side of the card. */
  question?: string;
  /** Content for the answer side of the card. */
  answer?: string;
  /** Estimated probability of recalling the card. */
  retrievability?: number | null;
}
export interface NoteGridSource extends BrowserPage<NoteGridSourceRow> {
  /** Current study day in the collection's scheduler. */
  today: number;
  /** Time at which the snapshot was evaluated. */
  now: number;
}
export interface NoteGridRow extends NoteGridSourceRow {
  /** Deck name or path in the collection. */
  deck: string;
  /** Scheduler position or time at which the card is due. */
  due: number | null;
  /** Ease factor used by the legacy scheduler. */
  cardEase: number | null;
  /** Scheduled review interval in days. */
  intervalDays: number | null;
  /** Original position in the new card queue. */
  originalPosition: number | null;
  /** FSRS memory stability in days. */
  stability: number | null;
  /** FSRS estimate of how difficult the card is to remember. */
  difficulty: number | null;
  /** Last modification time of the underlying note. */
  noteMod: number;
  /** Last modification time of the card. */
  cardMod: number | null;
  /** Number of reviews in the current scope. */
  reviews: number;
  /** Number of times a review returned to learning. */
  lapses: number;
}
export type NoteGridResults = BrowserPage<NoteGridRow>;
export type NoteResults = BrowserPage<BrowserNote>;
export interface NoteDetails {
  /** Note fields in schema order. */
  fields: CardFields["fields"];
  /** Tags included in this note details. */
  tags: string[];
  /** Cards included in this note details. */
  cards: Omit<BrowserCard, "question" | "noteId" | "dueDate" | "duePosition" | "tags">[];
}

export interface MoveDestination {
  /** Identifier for this move destination. */
  id: number;
  /** Full deck path, including parent names. */
  path: string;
  /** Number of items represented by this entry. */
  count: number;
}
export const schedulingActions = ["suspend", "unsuspend", "bury", "unbury"] as const;
export type SchedulingAction = (typeof schedulingActions)[number];
export type CardAction = { action: SchedulingAction } | { action: "flag"; flag: number };
export type TagSelection = { cardIds: number[] } | { noteIds: number[] };
export type TagMode = "add" | "remove";
export interface BatchTagSummary {
  /** Number of notes in the current scope. */
  notes: number;
  /** Number of cards in the current scope. */
  cards: number;
  /** Tags included in this batch tag summary. */
  tags: { name: string; notes: number }[];
}

export interface BrowserSelection {
  /** Note identifiers included in the operation. */
  noteIds: number[];
  /** Card identifiers included in the operation. */
  cardIds: number[];
  /** Representative card for each selected note. */
  firstCardIds: number[];
}

export interface BrowserCommands {
  /** Request browser search history. */
  browserSearchHistory: { input: { profile: string; query?: string }; output: string[] };
  /** Change saved search. */
  changeSavedSearch: { input: SavedSearchChange; output: null };
  /** Undo tags. */
  undoTags: { input: { ticket: string }; output: null };
  /** Request browser selection. */
  browserSelection: { input: TagSelection; output: BrowserSelection };
  /** Request batch tag summary. */
  batchTagSummary: { input: TagSelection; output: BatchTagSummary };
  /** Set notes marked. */
  setNotesMarked: {
    input: TagSelection & { marked: boolean };
    output: { changed: number; undoTicket?: string };
  };
  /** Change tags. */
  changeTags: {
    input: TagSelection & { mode: TagMode; tags: string };
    output: { changed: number; undoTicket?: string };
  };
  /** Toggle browser cards. */
  toggleBrowserCards: { input: BrowserToggle; output: { changed: number } };
  /** Change cards. */
  changeCards: { input: { cardIds: number[] } & CardAction; output: { changed: number } };
  /** Request browser filter values. */
  browserFilterValues: {
    input: { field: import("./search.ts").CollectionField };
    output: string[];
  };
  /** Move destinations. */
  moveDestinations: { input: Record<string, never>; output: MoveDestination[] };
  /** Move cards. */
  moveCards: {
    input: { cardIds: number[]; deckId: number };
    output: { moved: number; undoTicket?: string };
  };
  /** Undo move cards. */
  undoMoveCards: { input: { ticket: string }; output: null };
  /** Browse cards. */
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
  /** Request card grid source. */
  cardGridSource: { input: BrowserCommands["browseCards"]["input"]; output: CardGridSource };
  /** Browse card grid. */
  browseCardGrid: {
    input: Omit<BrowserCommands["browseCards"]["input"], "pageSize">;
    output: CardGridResults;
  };
  /** Request browser match IDs. */
  browserMatchIds: {
    input: {
      mode: "cards" | "notes";
      query: string;
      scope: CardScope;
      order?: { sort?: CardSort };
    };
    output: number[];
  };
  /** Request browser row range. */
  browserRowRange: {
    input: Omit<BrowserCommands["browserMatchIds"]["input"], "order"> & {
      sort?: CardSort;
      anchorId: number;
      targetId: number;
    };
    output: number[];
  };
  /** Request note grid source. */
  noteGridSource: {
    input: BrowserCommands["browseNotes"]["input"] & {
      includeFaces?: boolean;
      includeRetrievability?: boolean;
    };
    output: NoteGridSource;
  };
  /** Browse note grid. */
  browseNoteGrid: { input: BrowserCommands["noteGridSource"]["input"]; output: NoteGridResults };
  /** Browse notes. */
  browseNotes: {
    input: Omit<
      BrowserCommands["browseCards"]["input"],
      "dueOrder" | "includeAnswer" | "includeRetrievability" | "pageSize"
    >;
    output: NoteResults;
  };
  /** Request note details. */
  noteDetails: { input: { noteId: number }; output: NoteDetails };
  /** Request card inspector. */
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
  /** Request card info. */
  cardInfo: { input: { cardId: number }; output: CardInfo };
  /** Preview card. */
  previewCard: {
    input: { cardId: number; search?: PreviewSearch; follow?: boolean };
    output: null;
  };
  /** Preview preferences. */
  previewPreferences: { input: Record<string, never>; output: { backOnly: boolean } };
  /** Set preview back only. */
  setPreviewBackOnly: { input: { enabled: boolean }; output: null };
  /** Preview card IDs. */
  previewCardIds: { input: PreviewSearch; output: number[] };
  /** Preview at. */
  previewAt: { input: { token: string; index: number }; output: number };
}
