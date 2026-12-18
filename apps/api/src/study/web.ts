import type { Call, Commands } from "@orbit/contracts";
import { ratingFeedbackMs, type WebStudy } from "@orbit/contracts/study-review";
import { setTimeout as delay } from "node:timers/promises";
import { studyActions } from "./actions.ts";
import { StudySession } from "./session.ts";

const commands = [
  "startWebStudy",
  "studyQueue",
  "gradeStudyCard",
  "studyGradeResult",
  "buryStudyCard",
  "applyStudyScheduling",
  "endStudySession",
  "reviewSummary",
  "reviewSummaryAction",
] as const;
type Command = (typeof commands)[number];
type Request = { [K in Command]: { command: K; input: Commands[K]["input"] } }[Command];

// Anki has one selected deck per collection. An explicit start in a second
// tab supersedes the first tab's tickets. Only review commands serialize.
// Replication and ordinary reads never queue behind an animation.
export function webStudy(scheduler: Call, openFrame: () => Promise<string>) {
  const turns = studyActions(scheduler, openFrame);
  let session: StudySession | undefined;
  let summarySource: string | undefined;
  let revision = 0;
  let pending: Promise<unknown> = Promise.resolve();

  function current(id: string) {
    if (!session || session.id !== id) throw Error("This study session has changed.");
    return session;
  }
  function finish(s: StudySession, early: boolean) {
    // Finishing retires the review ticket. Allow the originating tab to
    // fetch its summary, which has its own ticket for undo and resume.
    summarySource = s.id;
    s.finish(early);
  }

  async function present(s: StudySession, feedback?: Promise<void>): Promise<WebStudy> {
    const id = s.id;
    // A failed preload must never turn a durable grade or undo into a
    // rejected mutation. The UI can retry the queue read separately.
    const next = await turns
      .prepare(
        s,
        () => revision,
        () => session === s,
        feedback,
      )
      .catch(() => undefined);
    if (next === undefined) return { id };
    if (!next) {
      finish(s, false);
      return { id, next: null };
    }
    return { id, next };
  }

  async function route({ command, input }: Request) {
    switch (command) {
      case "startWebStudy": {
        const deck = await scheduler("schedulerDeck", input);
        summarySource = undefined;
        session = new StudySession(deck);
        return present(session);
      }
      case "studyQueue": {
        if (input.id === summarySource) return null;
        const s = current(input.id);
        if (s.finished) return null;
        s.synced();
        const card = s.read(await turns.queue(s), input.resume);
        if (!card) finish(s, false);
        return card;
      }
      case "applyStudyScheduling":
        return turns.transform(current(input.id), input);
      case "studyGradeResult":
        return session?.gradeResult(input) ?? null;
      case "gradeStudyCard":
      case "buryStudyCard": {
        const s = current(input.id);
        const feedback =
          "rating" in input && input.animateRating ? delay(ratingFeedbackMs) : undefined;
        await turns.commit(s, input);
        return present(s, feedback);
      }
      case "endStudySession": {
        const s = current(input.id);
        if (!s.finished) finish(s, true);
        return null;
      }
      case "reviewSummary":
        if (!session?.finished || input.id !== summarySource)
          throw Error("This study session has changed.");
        return turns.summary(session);
      case "reviewSummaryAction": {
        const s = current(input.id);
        if (!s.finished) throw Error("This session is still in progress.");
        if (input.action === "close" || input.action === "browse") {
          const query = input.action === "browse" ? await turns.browse(s, input.rating) : undefined;
          session = undefined;
          summarySource = undefined;
          return query ? { query } : null;
        }
        if (input.action === "undo") await turns.undo(s, () => current(input.id));
        else if (!s.endedEarly) throw Error("This review queue is complete.");
        summarySource = undefined;
        s.resume();
        return present(s);
      }
    }
  }

  const supported = new Set<string>(commands);
  const call: Call = (command, input) => {
    if (!supported.has(command)) return scheduler(command, input);
    const result = pending.then(() => route({ command, input } as Request));
    pending = result.catch(() => {});
    return result as Promise<Commands[typeof command]["output"]>;
  };
  return {
    call,
    changed() {
      revision++;
      session?.synced();
    },
  };
}
