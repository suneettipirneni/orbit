import type { StudyGrade, StudyLogEntry, StudyQueueCard } from "@orbit/anki-renderer/types";
import type { LayoutCommands } from "./template-layout";
export type { StudyLogEntry, StudyQueueCard } from "@orbit/anki-renderer/types";

// Leave enough time for the rating fill to settle before replacing the controls.
export const ratingFeedbackMs = 240;

// Only the reviewer receives the next presentation, after the previous
// turn has been committed and Anki has selected its successor.
export interface PreparedStudyTurn {
  card: NonNullable<StudyReviewCommands["studyQueue"]["output"]>;
  face: { id: number; frame: string; card: LayoutCommands["previewFace"]["output"] };
}

export interface StudyReviewCommands {
  studyQueue: {
    input: { id: string };
    output: (StudyQueueCard & { presentation: string; elapsedMs: number }) | null;
  };
  applyStudyScheduling: {
    input: {
      id: string;
      turn: string;
      states: StudyReviewCommands["schedulerApplyTransform"]["input"]["states"];
    };
    output: StudyQueueCard;
  };
  buryStudyCard: { input: { id: string; turn: string }; output: null };
  schedulerBury: { input: { deckId: number; cardId: number; turn: string }; output: null };
  gradeStudyCard: {
    input: { id: string; turn: string; rating: 1 | 2 | 3 | 4; animateRating?: boolean };
    output: null;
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
  schedulerLog: {
    input: { entries: StudyLogEntry[] };
    output: { entries: StudyLogEntry[]; canUndo: boolean };
  };
  schedulerUndo: { input: { entry: StudyLogEntry }; output: null };
}
