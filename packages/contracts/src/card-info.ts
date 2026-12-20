import type { BrowserCard, CardFields } from "./index";

export interface ReviewEvent {
  /** Time the answer was recorded. */
  timestamp: number;
  /** Grade assigned to the answer. */
  rating: number;
  /** Scheduler classification of the review. */
  kind: string;
  /** Scheduled interval expressed in seconds. */
  intervalSeconds: number;
  /** Time spent answering in seconds. */
  seconds: number;
}

export interface CardInfo extends BrowserCard, CardFields {
  /** Content for the answer side of the card. */
  answer: string;
  /** Attachments referenced by the question. */
  questionMedia: { kind: "image" | "av" | "label"; name: string }[];
  /** Attachments referenced by the answer. */
  answerMedia: CardInfo["questionMedia"];
  /** Scheduled review interval in days. */
  intervalDays: number;
  /** Number of reviews in the current scope. */
  reviews: number;
  /** Number of times a review returned to learning. */
  lapses: number;
  /** Scheduling preset associated with this deck. */
  preset: string;
  /** Memory state used by the scheduler. */
  memory: { difficulty: number; stability: number } | null;
  /** Estimated probability of recalling the card. */
  retrievability: number | null;
  /** Recorded events in display order. */
  log: ReviewEvent[];
}
