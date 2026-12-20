export interface FilterTerm {
  /** Search expression used to narrow the results. */
  search: string;
  /** Maximum number of matching entries to include. */
  limit: number;
  /** Ordering rule used to arrange the entries. */
  order: number;
}
export interface FilteredDraft {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Version used to detect changes to the filtered draft. */
  revision: string;
  /** Name identifying this filtered draft. */
  name: string;
  /** Parsed conditions in the search expression. */
  terms: FilterTerm[];
  /** Apply scheduling changes from filtered study. */
  reschedule: boolean;
  /** Permit an empty result when building the deck. */
  allowEmpty: boolean;
  /** Delay after an Again rating. */
  again: number;
  /** Delay after a Hard rating. */
  hard: number;
  /** Delay after a Good rating. */
  good: number;
}
export interface FilteredOptions {
  /** Unsaved changes being edited. */
  draft: FilteredDraft;
  /** Ordering choices supported by the scheduler. */
  orders: { id: number; label: string }[];
  /** Optional second filter applied to the deck. */
  second: FilterTerm;
}
export interface FilteredPreview {
  /** Total number of matching items. */
  total: number;
  /** Rows in display order. */
  rows: {
    id: number;
    question: string;
    answer: string;
    deck: string;
    tags: string[];
    interval: number;
    dueDate: number | null;
    duePosition: number | null;
  }[];
}

export interface StudyClock {
  /** Current study day in the collection's scheduler. */
  today: number;
  /** Time at which the snapshot was evaluated. */
  now: number;
}
export interface FilteredPreviewSource {
  /** Total number of matching items. */
  total: number;
  /** Rows in display order. */
  rows: Pick<FilteredPreview["rows"][number], "id" | "question" | "answer">[];
  /** Time reference used for scheduling. */
  clock: StudyClock;
}
