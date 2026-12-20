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
  /** Identifier of the card in the collection. */
  cardId: number;
  /** Which side to display. */
  side: CardSide;
  /** Field content with markup preserved. */
  html: string;
  /** CSS classes applied to the card document body. */
  bodyClass: string;
  /** Apply the card's night mode styles. */
  night: boolean;
  /** Automatically play media on reveal. */
  autoplay: boolean;
  /** Optional playback order without changing inline audio indices. */
  autoplaySequence?: Array<{ side: CardSide; index: number }>;
  /** Playback instructions grouped by card side. */
  audio: { question: AudioVideoTag[]; answer: AudioVideoTag[] };
  /** Replay question audio when the answer appears. */
  replayQuestionOnAnswer: boolean;
  /** Built-in card layout recognized for native display. */
  stock?: { kind: "basic" | "cloze"; extraLength?: number } | null;
}

export interface AnkiNote {
  /** Identifier for this Anki note. */
  id: number;
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Identifier of the Anki note type. */
  noteTypeId: number;
  /** Note fields in schema order. */
  fields: Record<string, string>;
  /** Tags included in this Anki note. */
  tags: string[];
  /** Card identifiers included in the operation. */
  cardIds: number[];
}

export interface BrowserTemplateSettings {
  /** Content for the front side of the card. */
  front: string;
  /** Content for the back side of the card. */
  back: string;
  /** Typeface used by the field editor. */
  font: string;
  /** Size used to lay out this browser template settings. */
  size: number;
}

export interface CardTemplate {
  /** Name identifying this card template. */
  name: string;
  /** Content for the question side of the card. */
  question: string;
  /** Content for the answer side of the card. */
  answer: string;
}
export interface NoteType {
  /** Identifier for this note type. */
  id: number;
  /** Name identifying this note type. */
  name: string;
  /** Discriminator used to interpret this note type. */
  kind: "standard" | "cloze";
  /** Note fields in schema order. */
  fields: string[];
  /** Templates included in this note type. */
  templates: CardTemplate[];
  /** Styles shared by the card templates. */
  css: string;
}

export interface StudyQueueCard {
  /** Present only while an isolated browser scheduling transform is pending. */
  schedulingProgram?: string;
  /** Identifier of the card in the collection. */
  cardId: number;
  /** Current review turn. */
  turn: string;
  /** Deck name or path in the collection. */
  deck: string;
  /** Totals grouped by category. */
  counts: number[];
  /** Intervals included in this study queue card. */
  intervals: string[];
  /** Show counts in the study queue card. */
  showCounts: boolean;
  /** Show intervals in the study queue card. */
  showIntervals: boolean;
  /** Whether timed review actions are enabled. */
  autoAdvance?: {
    questionSeconds: number;
    answerSeconds: number;
    questionAction: number;
    answerAction: number;
    waitForAudio: boolean;
  };
  /** Timing settings used during review. */
  timer: { enabled: boolean; stopOnAnswer: boolean; limitSeconds: number };
}
export interface StudyLogEntry {
  /** Original local timestamp. Replay can move the physical row. */
  id: number;
  /** Stable identity of a paired grade, even before the server replies. */
  operationId?: string;
  /** Identifier of the card in the collection. */
  cardId: number;
  /** Grade assigned to the answer. */
  rating: number;
  /** Position within the current sequence. */
  step: number;
}
export interface StudyGrade {
  /** Stable ID assigned by the local host before sending the command to its worker. */
  commandId?: string;
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Identifier of the card in the collection. */
  cardId: number;
  /** Current review turn. */
  turn: string;
  /** Grade assigned to the answer. */
  rating: number;
  /** Time already spent on this turn in milliseconds. */
  elapsedMs: number;
}
