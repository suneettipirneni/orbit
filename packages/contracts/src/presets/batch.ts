export interface BatchOptimizationRow {
  id: number;
  name: string;
  decks: number;
  items: number;
  status: "optimized" | "unchanged" | "no-history" | "failed";
  error?: string;
}
export interface BatchOptimizationInput {
  deckId: number;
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
