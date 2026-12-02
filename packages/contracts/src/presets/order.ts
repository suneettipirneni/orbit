function choices(prefix: string, values: Record<string, string>) {
  return Object.entries(values).map(([key, label]) => ({ value: prefix + key, label }));
}
const mix = choices("REVIEW_MIX_", {
  MIX_WITH_REVIEWS: "Mix with reviews",
  AFTER_REVIEWS: "After reviews",
  BEFORE_REVIEWS: "Before reviews",
});
export const presetChoices = {
  newCardInsertOrder: choices("NEW_CARD_INSERT_ORDER_", {
    DUE: "Sequential (oldest first)",
    RANDOM: "Random",
  }),
  questionAction: choices("QUESTION_ACTION_", {
    SHOW_ANSWER: "Show answer",
    SHOW_REMINDER: "Show reminder",
  }),
  answerAction: choices("ANSWER_ACTION_", {
    BURY_CARD: "Bury card",
    ANSWER_AGAIN: "Answer Again",
    ANSWER_GOOD: "Answer Good",
    ANSWER_HARD: "Answer Hard",
    SHOW_REMINDER: "Show reminder",
  }),
  leechAction: choices("LEECH_ACTION_", { TAG_ONLY: "Tag only", SUSPEND: "Suspend card" }),
  newCardGatherPriority: choices("NEW_CARD_GATHER_PRIORITY_", {
    DECK: "Deck",
    DECK_THEN_RANDOM_NOTES: "Deck, then random notes",
    LOWEST_POSITION: "Lowest position first",
    HIGHEST_POSITION: "Highest position first",
    RANDOM_NOTES: "Random notes",
    RANDOM_CARDS: "Random cards",
  }),
  newCardSortOrder: choices("NEW_CARD_SORT_ORDER_", {
    TEMPLATE: "Card type, then gathered order",
    NO_SORT: "Order gathered",
    TEMPLATE_THEN_RANDOM: "Card type, then random",
    RANDOM_NOTE_THEN_TEMPLATE: "Random note, then card type",
    RANDOM_CARD: "Random",
  }),
  newMix: mix,
  interdayLearningMix: mix,
  reviewOrder: choices("REVIEW_CARD_ORDER_", {
    DAY: "Due date, then random",
    DAY_THEN_DECK: "Due date, then deck",
    DECK_THEN_DAY: "Deck, then due date",
    INTERVALS_ASCENDING: "Shortest interval first",
    INTERVALS_DESCENDING: "Longest interval first",
    EASE_ASCENDING: "Lowest ease first",
    EASE_DESCENDING: "Highest ease first",
    RETRIEVABILITY_ASCENDING: "Lowest retrievability first",
    RETRIEVABILITY_DESCENDING: "Highest retrievability first",
    RELATIVE_OVERDUENESS: "Relative overdueness",
    RANDOM: "Random",
    ADDED: "Order added",
    REVERSE_ADDED: "Latest added first",
  }),
};
