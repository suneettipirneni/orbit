export interface ConflictRating {
  timestamp: number;
  rating: number;
  milliseconds: number;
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
  canRestore: boolean;
}
export interface ConflictPage {
  entries: ConflictEntry[];
  next: number | null;
  total: number;
}
export interface ConflictDecision {
  id: string;
  version: string;
  choice: "keep" | "restore";
}
export interface ConflictReceipt {
  changed: string[];
  remaining: number;
  pending: number;
}
export interface ConflictHost {
  inspect(before: number | null): Promise<ConflictPage>;
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}
export interface ConflictInbox {
  inspect(before?: number | null): Promise<ConflictPage>;
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}
export function describeRating(rating?: ConflictRating | null): string;
export function describeConflict(entry: ConflictEntry): {
  title: string;
  fields: ConflictEntry["fields"];
  explanation: string;
  sample?: string;
};
