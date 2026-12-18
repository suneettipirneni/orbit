import type { StudyGrade, StudyLogEntry, StudyQueueCard } from "@orbit/anki-renderer/types";
import type { LayoutCommands } from "./template-layout";
export { submitCommand as submitGrade } from "@orbit/sync-client";
export type { StudyLogEntry, StudyQueueCard } from "@orbit/anki-renderer/types";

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
  card: NonNullable<StudyReviewCommands["studyQueue"]["output"]>;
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
  id: string;
  next?: PreparedStudyTurn | null;
}

export interface StudyReviewCommands {
  startWebStudy: { input: { deckId: number }; output: WebStudy };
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
  applyStudyScheduling: {
    input: {
      id: string;
      turn: string;
      states: StudyReviewCommands["schedulerApplyTransform"]["input"]["states"];
    };
    output: StudyQueueCard;
  };
  buryStudyCard: { input: { id: string; turn: string }; output: WebStudy | null };
  schedulerBury: { input: { deckId: number; cardId: number; turn: string }; output: null };
  studyGradeResult: {
    input: { id: string; turn: string; rating: 1 | 2 | 3 | 4 };
    output: WebStudy | null;
  };
  gradeStudyCard: {
    input: { id: string; turn: string; rating: 1 | 2 | 3 | 4; animateRating?: boolean };
    output: WebStudy | null;
  };
  showStudyInfo: { input: { id: string; position: "current" | "previous" }; output: null };
  schedulerDeck: { input: { deckId?: number }; output: { id: number; name: string } };
  schedulerQueue: {
    input: { deckId: number; runtime?: "node" | "browser" };
    output: StudyQueueCard | null;
  };
  schedulerApplyTransform: {
    input: {
      deckId: number;
      cardId: number;
      turn: string;
      states: Record<"current" | "again" | "hard" | "good" | "easy", Record<string, unknown>>;
    };
    output: StudyQueueCard;
  };
  schedulerGrade: {
    input: StudyGrade;
    output: StudyLogEntry | null;
  };
  schedulerGradeResult: {
    input: { commandId: string };
    output: StudyLogEntry | null;
  };
  schedulerLog: {
    input: { entries: StudyLogEntry[] };
    output: { entries: StudyLogEntry[]; canUndo: boolean; retainedAnswers?: number };
  };
  schedulerUndo: { input: { entry: StudyLogEntry }; output: null };
}
