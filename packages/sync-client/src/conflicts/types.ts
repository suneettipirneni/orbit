// The engine needs only stable operation identities. Application payloads
// extend this shape with the fields needed to compare saved alternatives.
export interface ConflictEntry {
  id: string;
  version: string;
  cursor: number;
}

export interface ConflictPage<E extends ConflictEntry = ConflictEntry> {
  entries: E[];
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
  /** Collection position when both counts were measured. Older hosts may omit this. */
  cursor?: number;
  changed: string[];
  /** Always collection-wide, even if the decision came from one record. */
  remaining: number;
  pending: number;
}

export interface ConflictHost {
  inspect(before: number | null, scope?: string): Promise<ConflictPage>;
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}

export interface ConflictInbox {
  /** Omit scope for the whole inbox. The application owns scope validation. */
  inspect(before?: number | null, scope?: string): Promise<ConflictPage>;
  resolve(decision: ConflictDecision): Promise<ConflictReceipt>;
}
