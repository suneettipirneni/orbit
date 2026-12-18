export type CardSide = "question" | "answer";
export type PackageFileIdentity = {
  dev: string;
  ino: string;
  size: string;
  mtimeNs: string;
} & ({ ctimeNs: string } | { birthtimeNs: string });
export type AudioVideoTag =
  | { kind: "file"; filename: string }
  | { kind: "tts"; text: string; lang: string; voices: string[]; speed: number; args: string[] };

/** Data returned by render_card_side(). Card HTML is intentionally never mounted in the host DOM. */
export interface RenderedFace {
  cardId: number;
  side: CardSide;
  html: string;
  bodyClass: string;
  night: boolean;
  autoplay: boolean;
  /** Optional playback order without changing inline audio indices. */
  autoplaySequence?: Array<{ side: CardSide; index: number }>;
  audio: { question: AudioVideoTag[]; answer: AudioVideoTag[] };
  replayQuestionOnAnswer: boolean;
  stock?: { kind: "basic" | "cloze"; extraLength?: number } | null;
}

export interface AnkiNote {
  id: number;
  guid: string;
  noteTypeId: number;
  fields: Record<string, string>;
  tags: string[];
  cardIds: number[];
}

export interface BrowserTemplateSettings {
  front: string;
  back: string;
  font: string;
  size: number;
}

export interface CardTemplate {
  name: string;
  question: string;
  answer: string;
}
export interface NoteType {
  id: number;
  name: string;
  kind: "standard" | "cloze";
  fields: string[];
  templates: CardTemplate[];
  css: string;
}

export interface StudyQueueCard {
  /** Present only while an isolated browser scheduling transform is pending. */
  schedulingProgram?: string;
  cardId: number;
  turn: string;
  deck: string;
  counts: number[];
  intervals: string[];
  showCounts: boolean;
  showIntervals: boolean;
  autoAdvance?: {
    questionSeconds: number;
    answerSeconds: number;
    questionAction: number;
    answerAction: number;
    waitForAudio: boolean;
  };
  timer: { enabled: boolean; stopOnAnswer: boolean; limitSeconds: number };
}
export interface StudyLogEntry {
  /** Original local timestamp. Replay can move the physical row. */
  id: number;
  /** Stable identity of a paired grade, even before the server replies. */
  operationId?: string;
  cardId: number;
  rating: number;
  step: number;
}
export interface StudyGrade {
  /** Stable ID assigned by the local host before sending the command to its worker. */
  commandId?: string;
  deckId: number;
  cardId: number;
  turn: string;
  rating: number;
  elapsedMs: number;
}
