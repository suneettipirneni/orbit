export const studyModes = [
  "newLimit",
  "reviewLimit",
  "forgotten",
  "ahead",
  "preview",
  "cram",
] as const;
export const cramKinds = ["new", "due", "review", "all"] as const;
export type StudyMode = (typeof studyModes)[number];
export type CramKind = (typeof cramKinds)[number];
export interface CustomStudyOptions {
  ticket: string;
  path: string;
  total: number;
  sessionName: string;
  existingSession: boolean;
  newLimit: number;
  reviewLimit: number;
  newCards: [number, number];
  reviewCards: [number, number];
  tags: { name: string; include: boolean; exclude: boolean }[];
}
export type StudyChoice = { ticket: string; amount: number } & (
  | { mode: Exclude<StudyMode, "cram"> }
  | { mode: "cram"; kind: CramKind; include: string[]; exclude: string[] }
);
export interface CustomStudyResult {
  deckId: number;
  path: string;
  cards: number;
  canUndo: boolean;
}
export interface CustomStudyCommands {
  customStudyOptions: { input: { deckId: number }; output: CustomStudyOptions };
  applyCustomStudy: { input: StudyChoice; output: CustomStudyResult };
  undoCustomStudy: { input: { ticket: string }; output: null };
}
