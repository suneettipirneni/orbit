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
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Full deck path, including parent names. */
  path: string;
  /** Total number of matching items. */
  total: number;
  /** Name of the temporary study session. */
  sessionName: string;
  /** Whether a previous study session can be resumed. */
  existingSession: boolean;
  /** Maximum new cards to introduce. */
  newLimit: number;
  /** Maximum reviews to schedule. */
  reviewLimit: number;
  /** New cards included in the current scope. */
  newCards: [number, number];
  /** Review cards included in the current scope. */
  reviewCards: [number, number];
  /** Tags included in this custom study options. */
  tags: { name: string; include: boolean; exclude: boolean }[];
}
export type StudyChoice = { ticket: string; amount: number } & (
  | { mode: Exclude<StudyMode, "cram"> }
  | { mode: "cram"; kind: CramKind; include: string[]; exclude: string[] }
);
export interface CustomStudyResult {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Full deck path, including parent names. */
  path: string;
  /** Number of cards in the current scope. */
  cards: number;
  /** Whether this change can still be reversed. */
  canUndo: boolean;
}
export interface CustomStudyCommands {
  /** Request custom study options. */
  customStudyOptions: { input: { deckId: number }; output: CustomStudyOptions };
  /** Apply custom study. */
  applyCustomStudy: { input: StudyChoice; output: CustomStudyResult };
  /** Undo custom study. */
  undoCustomStudy: { input: { ticket: string }; output: null };
}
