export interface FilterTerm {
  search: string;
  limit: number;
  order: number;
}
export interface FilteredDraft {
  deckId: number;
  revision: string;
  name: string;
  terms: FilterTerm[];
  reschedule: boolean;
  allowEmpty: boolean;
  again: number;
  hard: number;
  good: number;
}
export interface FilteredOptions {
  draft: FilteredDraft;
  orders: { id: number; label: string }[];
  second: FilterTerm;
}
export interface FilteredPreview {
  total: number;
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
  today: number;
  now: number;
}
export interface FilteredPreviewSource {
  total: number;
  rows: Pick<FilteredPreview["rows"][number], "id" | "question" | "answer">[];
  clock: StudyClock;
}
