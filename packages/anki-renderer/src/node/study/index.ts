import { schedulingProgram } from "../../scheduling/program.ts";
import { transformScheduling, type SchedulingStates } from "./custom-scheduling/transform.ts";
import { randomBytes } from "node:crypto";
import type { CoreCollection } from "@orbit/anki-core";
import type { StudyGrade, StudyLogEntry } from "../../types.ts";
import {
  customSchedulingSource,
  describeQueue,
  fingerprint,
  grades,
  readQueue,
  selectDeck,
} from "./queue.ts";
import { reviewDependencies } from "./dependencies.ts";
import { studyLog } from "./log.ts";

/** Create once per open collection so grading and undo share its issued turns and receipts. */
export function studyScheduler(core: CoreCollection, onQueue?: (noteIds: string[]) => void) {
  const log = studyLog(core);
  let issued:
    | {
        deckId: number;
        fingerprint: string;
        dependencies?: ReturnType<typeof reviewDependencies>;
        turn: string;
        states?: SchedulingStates;
        program?: string;
      }
    | undefined;
  return {
    reviewWatch: () => issued?.dependencies?.watch,
    invalidateReview(keys: string[], invalidated?: boolean) {
      if (!issued || !(invalidated ?? issued.dependencies?.affected(keys))) return false;
      issued = undefined;
      return true;
    },
    schedulerDeck({ deckId }: { deckId?: number } = {}) {
      const deck = selectDeck(core, deckId);
      issued = undefined;
      return deck;
    },
    schedulerQueue({ deckId, runtime = "node" }: { deckId: number; runtime?: "node" | "browser" }) {
      const queue = readQueue(core, deckId, onQueue ? 3 : 1);
      onQueue?.(queue.cards.map(({ card }) => card.noteId));
      const top = queue.cards[0];
      if (!top) {
        issued = undefined;
        return null;
      }
      const source = customSchedulingSource(core);
      const next = fingerprint(core, top, source);
      if (issued?.deckId !== deckId || issued.fingerprint !== next) {
        issued = undefined;
        const states =
          source && runtime === "node"
            ? transformScheduling(source, top.states, top.context, top.card.customData)
            : undefined;
        // Decode through the native protobuf before exposing an actionable turn.
        if (states) core.invoke("DescribeNextStates", states);
        issued = {
          deckId,
          fingerprint: next,
          dependencies: onQueue && reviewDependencies(core, top.card.id),
          turn: randomBytes(32).toString("hex"),
          states,
          program:
            source && runtime === "browser"
              ? schedulingProgram(source, top.states, top.context, top.card.customData)
              : undefined,
        };
      }
      if (issued.states) queue.cards[0] = { ...top, states: issued.states };
      return {
        ...describeQueue(core, queue, issued.turn),
        ...(issued.program && { schedulingProgram: issued.program }),
      };
    },
    schedulerApplyTransform({
      deckId,
      cardId,
      turn,
      states,
    }: {
      deckId: number;
      cardId: number;
      turn: string;
      states: SchedulingStates;
    }) {
      const queue = readQueue(core, deckId);
      const top = queue.cards[0];
      if (
        !top ||
        Number(top.card.id) !== cardId ||
        !issued ||
        issued.deckId !== deckId ||
        issued.turn !== turn ||
        issued.fingerprint !== fingerprint(core, top)
      )
        throw Error(
          "The current card changed. Reopen the current card before applying scheduling rules.",
        );
      if (!issued.program) throw Error("This turn has no pending scheduling transform.");
      for (const key of ["current", "again", "hard", "good", "easy"] as const)
        if (!states[key] || typeof states[key] !== "object" || Array.isArray(states[key]))
          throw Error(`Scheduling script removed the ${key} state.`);
      // Decode the untrusted frame result before it can become an actionable turn.
      core.invoke("DescribeNextStates", states);
      issued.states = structuredClone(states);
      issued.program = undefined;
      queue.cards[0] = { ...top, states: issued.states };
      return describeQueue(core, queue, turn);
    },
    schedulerGradeResult: log.result,
    schedulerGrade({ deckId, cardId, turn, rating, elapsedMs, commandId }: StudyGrade) {
      if (!Number.isInteger(rating) || rating < 1 || rating > 4)
        throw Error("Choose an Anki rating from 1 to 4.");
      if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 0)
        throw Error("Elapsed time must be a non-negative integer.");
      // A retry can arrive after this owner has reopened or already
      // issued another question. Return a receipt without touching the
      // current queue, Time Machine or this owner's undo authority.
      if (commandId) {
        const saved = log.result({ commandId });
        if (saved) {
          if (saved.cardId !== cardId || saved.rating !== rating)
            throw Error("That grade ticket already identifies a different answer.");
          return saved;
        }
      }
      const top = readQueue(core, deckId).cards[0];
      if (
        !top ||
        Number(top.card.id) !== cardId ||
        !issued ||
        issued.deckId !== deckId ||
        issued.turn !== turn ||
        issued.fingerprint !== fingerprint(core, top)
      )
        throw Error("The current card changed. Reveal the current answer before rating it.");
      if (issued.program)
        throw Error("Wait for custom scheduling to finish before rating this card.");
      const { stamp: answeredAt, paired } = log.answerTime();
      const grade = grades[rating - 1];
      const answer = {
        cardId: top.card.id,
        currentState: issued.states?.current ?? {
          ...top.states.current,
          customData: top.card.customData,
        },
        newState: (issued.states ?? top.states)[grade],
        rating: grade.toUpperCase(),
        answeredAtMillis: String(answeredAt),
        millisecondsTaken: Math.min(elapsedMs, 0xffffffff),
      };
      // A local renderer can lose the IPC reply just as a paired one
      // can. Give every identified tap a receipt. Unticketed local
      // callers still use Anki's ordinary synchronous command.
      const ticketed = paired || commandId !== undefined;
      const saved = ticketed
        ? core.invoke<StudyLogEntry>("OrbitAnswerCard", { ...answer, commandId: commandId ?? turn })
        : undefined;
      if (!ticketed) core.invoke("AnswerCard", answer);
      issued = undefined;
      return log.record(answeredAt, cardId, rating, saved);
    },
    schedulerBury({ deckId, cardId, turn }: { deckId: number; cardId: number; turn: string }) {
      const top = readQueue(core, deckId).cards[0];
      if (
        !top ||
        Number(top.card.id) !== cardId ||
        !issued ||
        issued.deckId !== deckId ||
        issued.turn !== turn ||
        issued.fingerprint !== fingerprint(core, top)
      )
        throw Error("The current card changed. Reopen the current card before burying it.");
      core.invoke("BuryOrSuspendCards", { cardIds: [cardId], mode: "BURY_USER" });
      issued = undefined;
      return null;
    },
    schedulerLog: ({ entries }: { entries: StudyLogEntry[] }) => log.read(entries),
    schedulerUndo({ entry }: { entry: StudyLogEntry }) {
      const result = log.undo(entry);
      issued = undefined;
      return result;
    },
  };
}
