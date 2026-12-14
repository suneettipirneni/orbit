// A comparison has three identities with different lifetimes. The cursor
// positions it for pagination, the ID selects the retained operation, and
// the version identifies what the person actually compared. A later grade
// can change the comparison without changing its ID. Always submit the
// version obtained with the displayed fields, even after a background read.

export interface ConflictRating {
  /** Original answer time in milliseconds since the Unix epoch. */
  timestamp: number;
  /** Anki grades run from 1 (Again) through 4 (Easy). */
  rating: number;
  /** Time spent answering this particular question. */
  milliseconds: number;
  /** Anki records short delays as negative seconds and longer intervals as days. */
  interval: number;
}

export interface ConflictEntry {
  id: string;
  version: string;
  cursor: number;
  kind: "note" | "review" | "search" | "import" | "other";
  /** Counts cover the entire operation. Only short front-field excerpts reach the UI. */
  batch?: { notes: number; cards: number; sample: string[] };
  subject?: string;
  caption?: string | null;
  /** Existing destination for a new note whose original deck was removed. */
  restoreDeck?: string;
  tables: string[];
  fields: { name: string; base: string | null; current: string | null; retained: string | null }[];
  current?: ConflictRating | null;
  retained?: ConflictRating;
  /** Complete alternative in schedule order, present for linked answers. */
  retainedReviews?: ConflictRating[];
  /** The local owner could prepare a safe replacement when it inspected this version. */
  canRestore: boolean;
}

export interface ConflictPage {
  entries: ConflictEntry[];
  next: number | null;
  /** Number of open comparisons in this scope, including older pages. */
  total: number;
}

export interface ConflictDecision {
  id: string;
  version: string;
  choice: "keep" | "restore";
}

export interface ConflictReceipt {
  changed: string[];
  /** Always collection-wide, even if the decision came from one card. */
  remaining: number;
  pending: number;
}

export interface ConflictDescription {
  title: string;
  fields: ConflictEntry["fields"];
  explanation: string;
  sample?: string;
}

export interface ConflictHost {
  inspect(before: number | null, cardId?: string): Promise<ConflictPage>;
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}

export interface ConflictInbox {
  /** Omit cardId for the whole inbox. IDs stay decimal strings across JS bridges. */
  inspect(before?: number | null, cardId?: string): Promise<ConflictPage>;
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}
