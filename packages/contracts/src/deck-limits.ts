export interface LimitPolicies {
  /** Allow new cards after reaching the review limit. */
  newCardsIgnoreReviewLimit: boolean;
  /** Enforce ancestor limits when studying a subdeck. */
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
  /** New card limit override for this deck. */
  deckNew: number | null;
  /** Review limit override for this deck. */
  deckReview: number | null;
  /** New card limit override for today. */
  todayNew: number | null;
  /** Review limit override for today. */
  todayReview: number | null;
}
export interface DeckLimits {
  /** Rules controlling the operation. */
  policy: LimitPolicies;
  /** Full deck path, including parent names. */
  path: string;
  /** Identifier of the scheduling preset. */
  presetId: number;
  /** Scheduling preset associated with this deck. */
  preset: string;
  /** Number of decks using the preset. */
  presetDecks: number;
  /** Default daily new card limit from the preset. */
  presetNew: number;
  /** Default daily review limit from the preset. */
  presetReview: number;
  /** Settings that take precedence over the defaults. */
  overrides: LimitOverrides;
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
}
export interface DeckLimitCommands {
  /** Request deck limits. */
  deckLimits: { input: { deckId: number }; output: DeckLimits };
  /** Save deck limits. */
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
