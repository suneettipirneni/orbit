import type { SchedulingStates } from "./custom-scheduling/transform.ts";
import { reviewOptions } from "./timer.ts";
import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";
import type { StudyQueueCard } from "../../types.ts";

export const grades = ["again", "hard", "good", "easy"] as const;

interface QueuedCard {
  /** Card being displayed or edited. */
  card: { id: string; noteId: string; deckId: string; originalDeckId: string; customData: string };
  /** Host state required to interpret the operation. */
  context: { deckName: string };
  /** Candidate scheduling states for the current card. */
  states: SchedulingStates;
}
interface Queue {
  /** Cards included in this queue. */
  cards: QueuedCard[];
  /** Number of new cards available to study. */
  newCount: number;
  /** Number of cards waiting in learning queues. */
  learningCount: number;
  /** Number of review cards due. */
  reviewCount: number;
}
type Deck = { id: string; name: string };

export function selectDeck(core: CoreCollection, deckId?: number) {
  const current = core.invoke<Deck>("GetCurrentDeck");
  const deck =
    deckId === undefined || Number(current.id) === deckId
      ? current
      : core.invoke<Deck>("GetDeck", { did: deckId });
  if (current.id !== deck.id) core.invoke("SetCurrentDeck", { did: deck.id });
  return { id: Number(deck.id), name: deck.name };
}

export function customSchedulingSource(core: CoreCollection) {
  return core.invoke<{ val: string }>("GetConfigString", { key: "CARD_STATE_CUSTOMIZER" }).val;
}

export function readQueue(core: CoreCollection, deckId: number, fetchLimit = 1) {
  if (Number(core.invoke<Deck>("GetCurrentDeck").id) !== deckId) {
    // Anki falls back to Default when a peer removes the open deck.
    // End this queue without issuing a card from a different deck.
    if (!core.query("SELECT 1 FROM decks WHERE id=?", [deckId]).length)
      return { cards: [], newCount: 0, learningCount: 0, reviewCount: 0 } satisfies Queue;
    throw Error("The selected deck changed. Reopen Study deck.");
  }
  return core.invoke<Queue>("GetQueuedCards", { fetchLimit });
}

export function fingerprint(
  core: CoreCollection,
  top: QueuedCard,
  source = customSchedulingSource(core),
) {
  // Learning elapsedSecs advances while a person reads the card. The native
  // scheduler recalculates it on grading. An edit to the displayed note or a
  // change to the actual card/scheduling state must invalidate its turn.
  const current = JSON.stringify(top.states.current, (key, value) =>
    key === "elapsedSecs" ? undefined : value,
  );
  const note = core.invoke("GetNote", { nid: top.card.noteId });
  return createHash("sha256")
    .update(JSON.stringify([top.card, current, note, source]))
    .digest("hex");
}

export function describeQueue(core: CoreCollection, queue: Queue, turn: string): StudyQueueCard {
  const { card, context, states } = queue.cards[0];
  const { reviewing } = core.invoke<{
    reviewing: { showRemainingDueCounts: boolean; showIntervalsOnButtons: boolean };
  }>("GetPreferences");
  return {
    cardId: Number(card.id),
    turn,
    deck: context.deckName,
    counts: [queue.newCount, queue.learningCount, queue.reviewCount],
    intervals: core.invoke<{ vals: string[] }>("DescribeNextStates", states).vals,
    showCounts: reviewing.showRemainingDueCounts,
    showIntervals: reviewing.showIntervalsOnButtons,
    ...reviewOptions(core, card),
  };
}
