import { matchStudyCards, type LocalCard, type StudySet } from "@orbit/study-sync/shelf";
import type { CardRef, PatchCard } from "@orbit/contracts/study-sets";
type Entry = { ref: CardRef } & (
  | { card?: never; target?: never; status: "Multiple matches" | "Missing" }
  | { card: LocalCard; target?: never; status: "Suspended" | "Active" }
  | { card: LocalCard; target: boolean; status: "Already matches" | "Suspend" | "Unsuspend" }
);
export type Review = { set: StudySet; rows: Entry[] } & (
  | { incoming: true; selection: false }
  | { incoming: false; selection: boolean }
);
export function reviewRows(set: StudySet, cards: LocalCard[], patch?: PatchCard[]): Entry[] {
  const matches = matchStudyCards(set.refs, cards, (card) => card.ref);
  return set.refs.map((ref, i): Entry => {
    const card = matches[i];
    if (!card) return { ref, status: card === null ? "Multiple matches" : "Missing" };
    if (!patch) return localRow(card);
    const target = patch[i].suspended;
    return {
      ref,
      card,
      target,
      status: target === card.suspended ? "Already matches" : target ? "Suspend" : "Unsuspend",
    };
  });
}

// A direct selection already identifies local rows, even when multiple
// imported cards share the same portable reference.
export function localRow(card: LocalCard): Entry {
  return { ref: card.ref, card, status: card.suspended ? "Suspended" : "Active" };
}

// Incoming suspensions require an explicit choice. Only restorations
// are preselected when a patch is opened.
export function initialSelection(review: Review) {
  return new Set(
    review.rows.flatMap((r) =>
      r.card && (!review.incoming || (r.target === false && r.card.suspended)) ? [r.card.id] : [],
    ),
  );
}
