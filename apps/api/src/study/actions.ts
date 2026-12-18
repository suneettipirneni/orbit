import type { Call, Commands, PreparedStudyTurn } from "@orbit/contracts";
import { submitGrade } from "@orbit/contracts/study-review";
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
        ? await submitGrade(
            input.turn,
            (commandId) =>
              scheduler("schedulerGrade", {
                ...card,
                commandId,
                rating: input.rating,
                elapsedMs: Math.floor(performance.now() - s.cardStarted),
              }),
            async (commandId) => {
              const saved = await scheduler("schedulerGradeResult", { commandId });
              return saved?.cardId === card.cardId && saved.rating === input.rating ? saved : null;
            },
          )
        : await scheduler("schedulerBury", card);
    s.committed("rating" in input ? input.rating : undefined);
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
  async function prepare(
    s: StudySession,
    revision: () => number,
    current: () => boolean,
    feedback?: Promise<void>,
  ): Promise<PreparedStudyTurn | null | undefined> {
    const start = revision();
    const candidate = await queue(s);
    if (!current()) return;
    const face = candidate
      ? await Promise.all([
          openFrame(),
          scheduler("previewFace", {
            cardId: candidate.cardId,
            side: "question",
            typedAnswer: "",
            includeAnswer: true,
          }),
        ])
      : undefined;
    if (feedback) await feedback;
    if (!current()) return;
    // A sync page can land while the button fills. Ask the scheduler
    // once for current counts and its ticket. A matching card ID alone
    // cannot establish that its text, template and preset are unchanged.
    const checkpoint = revision();
    const card = checkpoint === start ? candidate : await queue(s);
    if (!current() || checkpoint !== revision()) return;
    if (!card) return null;
    if (!face || candidate?.turn !== card.turn || candidate.cardId !== card.cardId) return;
    return { card: s.present(card), face: { id: card.cardId, frame: face[0], card: face[1] } };
  }

  async function summary(s: StudySession) {
    const log = await scheduler("schedulerLog", { entries: s.entries });
    return s.summary(log.entries, log.canUndo, log.retainedAnswers);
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
    // Keep retained alternatives in this session. A physical timestamp
    // can change on replay, while the local undo step stays the same.
    s.entries = s.entries.filter((e) => e.step !== entry.step);
    s.previous = log.entries.at(-2)?.cardId;
  }

  return { queue, commit, transform, prepare, summary, browse, undo };
}
