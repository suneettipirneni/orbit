import type { BrowserCard, CardFields } from "./index";

export interface ReviewEvent {
  timestamp: number;
  rating: number;
  kind: string;
  intervalSeconds: number;
  seconds: number;
}

export interface CardInfo extends BrowserCard, CardFields {
  answer: string;
  questionMedia: { kind: "image" | "av" | "label"; name: string }[];
  answerMedia: CardInfo["questionMedia"];
  intervalDays: number;
  reviews: number;
  lapses: number;
  preset: string;
  memory: { difficulty: number; stability: number } | null;
  retrievability: number | null;
  log: ReviewEvent[];
}
