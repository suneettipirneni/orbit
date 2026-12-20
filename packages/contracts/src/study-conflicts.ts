import type { ConflictEntry as OperationConflict } from "@orbit/sync-client";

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

export interface ConflictEntry extends OperationConflict {
  /** Discriminator used to interpret this conflict entry. */
  kind: "note" | "review" | "search" | "import" | "other";
  /** Counts cover the entire operation. Only short front-field excerpts reach the UI. */
  batch?: { notes: number; cards: number; sample: string[] };
  /** Record affected by the conflict. */
  subject?: string;
  /** Short explanation displayed beside the item. */
  caption?: string | null;
  /** Existing destination for a new note whose original deck was removed. */
  restoreDeck?: string;
  /** Tables affected by the change. */
  tables: string[];
  /** Field differences shown in the comparison. */
  fields: { name: string; base: string | null; current: string | null; retained: string | null }[];
  /** Value currently in the collection. */
  current?: ConflictRating | null;
  /** Alternative preserved for comparison. */
  retained?: ConflictRating;
  /** Complete alternative in schedule order, present for linked answers. */
  retainedReviews?: ConflictRating[];
  /** The local owner could prepare a safe replacement when it inspected this version. */
  canRestore: boolean;
}

export interface ConflictDescription {
  /** Heading shown to the user. */
  title: string;
  /** Note fields in schema order. */
  fields: ConflictEntry["fields"];
  /** Reason for the reported result. */
  explanation: string;
  /** Representative example shown before applying the change. */
  sample?: string;
}

export type ConflictPage = import("@orbit/sync-client").ConflictPage<ConflictEntry>;
