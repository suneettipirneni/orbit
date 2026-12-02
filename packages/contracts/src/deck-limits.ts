export interface LimitPolicies {
  newCardsIgnoreReviewLimit: boolean;
  applyAllParentLimits: boolean;
}
export function validLimitPolicies(value: unknown): value is Partial<LimitPolicies> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length > 0 &&
    entries.every(
      ([key, value]) =>
        ["newCardsIgnoreReviewLimit", "applyAllParentLimits"].includes(key) &&
        typeof value === "boolean",
    )
  );
}
export interface LimitOverrides {
  deckNew: number | null;
  deckReview: number | null;
  todayNew: number | null;
  todayReview: number | null;
}
export interface DeckLimits {
  policy: LimitPolicies;
  path: string;
  presetId: number;
  preset: string;
  presetDecks: number;
  presetNew: number;
  presetReview: number;
  overrides: LimitOverrides;
  ticket: string;
}
export interface DeckLimitCommands {
  deckLimits: { input: { deckId: number }; output: DeckLimits };
  saveDeckLimits: {
    input: {
      ticket: string;
      overrides: LimitOverrides;
      policy?: Partial<LimitPolicies>;
      preset?: { new?: number; review?: number };
    };
    output: null;
  };
}
