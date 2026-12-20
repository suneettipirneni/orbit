import type { Face, StudyHost } from "./collection.ts";

export type Turn = {
  id: string;
  cardID: string;
  deckName: string;
  face: Face;
  remaining: number;
  counts: number[];
  intervals: string[];
};
export const grades = ["again", "hard", "good", "easy"] as const;
export type Grade = (typeof grades)[number];
export interface ReviewProgress {
  /** Number of answers in the current scope. */
  answers: number;
  /** Answers retained for comparison after synchronization. */
  retainedAnswers: number;
}
interface Page {
  /** Current review turn. */
  turn?: Turn;
  /** Steps included in this page. */
  steps: number[];
  /** Identifier of the card awaiting review. */
  queuedCardID?: string;
  /** Work completed so far. */
  progress?: ReviewProgress;
}

// Bind the local media URL only when presenting a face. The core owns
// each issued token, its elapsed time, and its post-commit receipt.
export function createReviewer(host: StudyHost) {
  async function command<T>(op: string, params: object): Promise<T> {
    return JSON.parse(
      await host.study(JSON.stringify({ action: "review", command: { op, ...params } })),
    );
  }
  async function present(op: "next" | "refresh", params: object) {
    const page = await command<Page>(op, params);
    if (page.turn) page.turn.face.media = host.studyMedia;
    return page;
  }
  return {
    async next(deck: string) {
      return (await present("next", { deck })).turn ?? null;
    },
    refreshReview(deck: string, token: string | null, session: string) {
      return present("refresh", { deck, token, session });
    },
    async grade(token: string, grade: Grade, session: string) {
      return (await command<{ steps: number[] }>("grade", { token, grade, session })).steps;
    },
    gradeResult: (token: string, grade: Grade, session: string) =>
      command<number[] | null>("result", { token, grade, session }),
    async buryReview(token: string) {
      await command("bury", { token });
    },
    async undoReview(step: number) {
      await command("undo", { step });
    },
  };
}
