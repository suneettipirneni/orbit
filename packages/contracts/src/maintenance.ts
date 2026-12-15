export interface MediaCheck {
  checked: number;
  missing: string[];
  missingNotes: number[];
  retained: number;
  awaitingReplay: boolean;
  /** A script or add-on filter in a live or recoverable card could reference any file. */
  scriptedMedia: boolean;
  unused: { id: string; name: string; size: number }[];
  haveTrash: boolean;
  report: string;
}
export interface EmptyCardGroup {
  noteId: number;
  title: string;
  cards: number[];
  allEmpty: boolean;
  templates: string[];
  noteType: string;
  totalCards: number;
}
export interface EmptyCardReport {
  rows: EmptyCardGroup[];
  ticket: string | null;
}

export interface EmptyCardReceipt {
  cards: number;
  notes: number;
  canUndo: boolean;
}

export interface DuplicateGroup {
  value: string;
  notes: number[];
}
export interface DatabaseCheck {
  checked: number;
  repairs: string[];
  summary: string;
}
