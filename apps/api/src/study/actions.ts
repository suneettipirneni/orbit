import type { Call, Commands } from "@orbit/contracts";
import type { StudySession } from "./session.ts";
import { performance } from "node:perf_hooks";

// Both local hosts issue opaque tickets. The renderer supplies only its
// rating and ticket. Card, deck, elapsed time and undo come from the owner.
export function studyActions(scheduler: Call, openFrame: () => Promise<string>) {
  const queue = (s: StudySession) =>
    scheduler("schedulerQueue", { deckId: s.deck.id, runtime: "browser" });

  function target(s: StudySession, turn: string) {
    if (!s.card || !s.accepts(turn)) throw Error("This card has already changed.");
    return { cardId: s.card.cardId, deckId: s.deck.id, turn: s.card.turn };
  }

  async function commit(
    s: StudySession,
    input: Commands["gradeStudyCard" | "buryStudyCard"]["input"],
  ) {
    const card = target(s, input.turn);
    const receipt =
      "rating" in input
        ? await scheduler("schedulerGrade", {
            ...card,
            rating: input.rating,
            elapsedMs: Math.floor(performance.now() - s.cardStarted),
          })
        : await scheduler("schedulerBury", card);
    if (receipt) s.entries.push(receipt);
    s.previous = card.cardId;
    s.card = undefined;
  }

  async function transform(s: StudySession, input: Commands["applyStudyScheduling"]["input"]) {
    const ready = await scheduler("schedulerApplyTransform", {
      ...target(s, input.turn),
      states: input.states,
    });
    s.card = ready;
    return { ...ready, turn: s.turn };
  }

  // Never predict which card follows a grade. Prepare both faces after
  // local commit, then issue the presentation only once feedback settles.
  async function prepare(s: StudySession, current: () => boolean) {
    const card = await queue(s);
    if (!current()) return;
    if (!card) return null;
    const [frame, result] = await Promise.all([
      openFrame(),
      scheduler("previewFace", {
        cardId: card.cardId,
        side: "question",
        typedAnswer: "",
        includeAnswer: true,
      }),
    ]);
    if (current()) return { card, face: { id: card.cardId, frame, card: result } };
  }

  async function summary(s: StudySession) {
    const log = await scheduler("schedulerLog", { entries: s.entries });
    return s.summary(log.entries, log.canUndo);
  }

  async function browse(s: StudySession, rating?: number) {
    const { entries } = await scheduler("schedulerLog", { entries: s.entries });
    const ids = new Set(entries.filter((e) => !rating || e.rating === rating).map((e) => e.cardId));
    if (!ids.size) throw Error("These ratings no longer have cards to browse.");
    return "cid:" + [...ids].join(",");
  }

  async function undo(s: StudySession, current: () => void) {
    const log = await scheduler("schedulerLog", { entries: s.entries });
    current();
    const entry = log.entries.at(-1);
    if (!entry || !log.canUndo)
      throw Error("Another collection change now comes after this rating.");
    await scheduler("schedulerUndo", { entry });
    s.entries = log.entries.filter((e) => e.id !== entry.id);
    s.previous = s.entries.at(-1)?.cardId;
  }

  return { queue, commit, transform, prepare, summary, browse, undo };
}
