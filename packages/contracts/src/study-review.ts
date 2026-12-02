import type { StudyGrade, StudyLogEntry, StudyQueueCard } from "@orbit/anki-renderer/types";
export type { StudyLogEntry, StudyQueueCard } from "@orbit/anki-renderer/types";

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
  gradeStudyCard: { input: { id: string; turn: string; rating: 1 | 2 | 3 | 4 }; output: null };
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
