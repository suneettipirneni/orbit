import type { StudyGrade, StudyLogEntry, StudyQueueCard } from "@orbit/anki.js/types";
import type { LayoutCommands } from "./template-layout";
export { submitCommand as submitGrade } from "@orbit/sync-client";
export type { StudyLogEntry, StudyQueueCard } from "@orbit/anki.js/types";

// Both hosts save immediately. Keep a short press animation with two
// frames of headroom at 60 Hz, then start the next question's timer.
export const ratingPressMs = 70;
export const ratingFeedbackMs = 120;

// A retained grade is available for comparison, but does not contribute
// to the accepted schedule or this session's answer count.
export function retainedAnswerNotice(count: number) {
  return (
    (count === 1 ? "1 answer" : count.toLocaleString() + " answers") +
    " saved for comparison in Orbit Sync."
  );
}

// Only the reviewer receives the next presentation, after the previous
// turn has been committed and Anki has selected its successor.
export interface PreparedStudyTurn {
  /** Card being displayed or edited. */
  card: NonNullable<StudyReviewCommands["studyQueue"]["output"]>;
  /** Rendered side of the current card. */
  face: { id: number; frame: string; card: LayoutCommands["previewFace"]["output"] };
}

// Preserve a visible answer until the student explicitly accepts a change.
// Both clients read the queue again on acceptance. It can move while waiting.
export type ReviewChange = "updated" | "advanced" | "finished";

export function reviewChangeFor<Id extends number | string>(
  current: Id,
  queued?: Id,
): ReviewChange {
  if (queued === undefined) return "finished";
  return current === queued ? "updated" : "advanced";
}

export const reviewChange = {
  updated: { message: "This card changed during sync.", action: "Show updated card" },
  advanced: { message: "The review queue changed during sync.", action: "Continue review" },
  finished: { message: "No cards are due after sync.", action: "Finish review" },
} satisfies Record<ReviewChange, { message: string; action: string }>;

// Electron delivers prepared turns over IPC. The local web host returns
// them in the command response. A missing next turn asks for a fresh read,
// while an explicit null means the queue is complete.
export interface WebStudy {
  /** Session identifier used in subsequent study commands. */
  id: string;
  /** Prepared successor, null when finished, or absent when a fresh read is needed. */
  next?: PreparedStudyTurn | null;
}

export interface StudyReviewCommands {
  /** Start web study. */
  startWebStudy: { input: { deckId: number }; output: WebStudy };
  /** Request study queue. */
  studyQueue: {
    input: { id: string; resume?: boolean };
    output:
      | (StudyQueueCard & {
          presentation: string;
          elapsedMs: number;
          preserved?: boolean;
          change?: ReviewChange;
        })
      | null;
  };
  /** Apply study scheduling. */
  applyStudyScheduling: {
    input: {
      id: string;
      turn: string;
      states: StudyReviewCommands["schedulerApplyTransform"]["input"]["states"];
    };
    output: StudyQueueCard;
  };
  /** Bury study card. */
  buryStudyCard: { input: { id: string; turn: string }; output: WebStudy | null };
  /** Request scheduler bury. */
  schedulerBury: { input: { deckId: number; cardId: number; turn: string }; output: null };
  /** Request study grade result. */
  studyGradeResult: {
    input: { id: string; turn: string; rating: 1 | 2 | 3 | 4 };
    output: WebStudy | null;
  };
  /** Grade study card. */
  gradeStudyCard: {
    input: { id: string; turn: string; rating: 1 | 2 | 3 | 4; animateRating?: boolean };
    output: WebStudy | null;
  };
  /** Show study info. */
  showStudyInfo: { input: { id: string; position: "current" | "previous" }; output: null };
  /** Request scheduler deck. */
  schedulerDeck: { input: { deckId?: number }; output: { id: number; name: string } };
  /** Request scheduler queue. */
  schedulerQueue: {
    input: { deckId: number; runtime?: "node" | "browser" };
    output: StudyQueueCard | null;
  };
  /** Request scheduler apply transform. */
  schedulerApplyTransform: {
    input: {
      deckId: number;
      cardId: number;
      turn: string;
      states: Record<"current" | "again" | "hard" | "good" | "easy", Record<string, unknown>>;
    };
    output: StudyQueueCard;
  };
  /** Request scheduler grade. */
  schedulerGrade: {
    input: StudyGrade;
    output: StudyLogEntry | null;
  };
  /** Request scheduler grade result. */
  schedulerGradeResult: {
    input: { commandId: string };
    output: StudyLogEntry | null;
  };
  /** Request scheduler log. */
  schedulerLog: {
    input: { entries: StudyLogEntry[] };
    output: { entries: StudyLogEntry[]; canUndo: boolean; retainedAnswers?: number };
  };
  /** Request scheduler undo. */
  schedulerUndo: { input: { entry: StudyLogEntry }; output: null };
}
