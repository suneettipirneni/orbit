// The engine needs only stable operation identities. Application payloads
// extend this shape with the fields needed to compare saved alternatives.
export interface ConflictEntry {
  /** Identifier for this conflict entry. */
  id: string;
  /** Version checked when resolving this comparison. */
  version: string;
  /** Position in the ordered change stream. */
  cursor: number;
}

export interface ConflictPage<E extends ConflictEntry = ConflictEntry> {
  /** Items returned in this page. */
  entries: E[];
  /** Cursor for the next older page. */
  next: number | null;
  /** Number of open comparisons in this scope, including older pages. */
  total: number;
}

export interface ConflictDecision {
  /** Identifier for this conflict decision. */
  id: string;
  /** Version the user reviewed before choosing. */
  version: string;
  /** Selected resolution or action. */
  choice: "keep" | "restore";
}

export interface ConflictReceipt {
  /** Collection position when both counts were measured. Older hosts may omit this. */
  cursor?: number;
  /** Dependencies to invalidate after resolution. */
  changed: string[];
  /** Always collection-wide, even if the decision came from one record. */
  remaining: number;
  /** Changes awaiting synchronization after resolution. */
  pending: number;
}

export interface ConflictHost {
  /** Reads a page of unresolved changes. */
  inspect(before: number | null, scope?: string): Promise<ConflictPage>;
  /** Applies the selected conflict decision. */
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}

export interface ConflictInbox {
  /** Omit scope for the whole inbox. The application owns scope validation. */
  inspect(before?: number | null, scope?: string): Promise<ConflictPage>;
  /** Applies the selected conflict decision. */
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}
