export interface BatchOptimizationRow {
  /** Identifier for this batch optimization row. */
  id: number;
  /** Name identifying this batch optimization row. */
  name: string;
  /** Number of decks in the current scope. */
  decks: number;
  /** Number of items in the current scope. */
  items: number;
  /** Current progress or outcome. */
  status: "optimized" | "unchanged" | "no-history" | "failed";
  /** Failure to report for the current operation. */
  error?: string;
}
export interface BatchOptimizationInput {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Identifies the in-progress job for cancellation. */
  job: string;
}
export function validBatchOptimization(input: unknown): input is BatchOptimizationInput {
  if (!input || typeof input !== "object") return false;
  const { deckId, job } = input as BatchOptimizationInput;
  return (
    Number.isSafeInteger(deckId) &&
    deckId > 0 &&
    typeof job === "string" &&
    /^[a-f0-9]{32}$/.test(job)
  );
}
