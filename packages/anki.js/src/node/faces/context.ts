import type { CoreCollection } from "@orbit/anki.js";
import type { CardSide } from "../../types.ts";

interface FaceNote {
  /** Identifier of the Anki note type. */
  notetypeId: string | number;
  /** Note fields in schema order. */
  fields: string[];
}
interface DraftLayout {
  /** Name identifying this draft layout. */
  name: string;
  /** Content for the front side of the card. */
  front: string;
  /** Content for the back side of the card. */
  back: string;
  /** Styles shared by the card templates. */
  css: string;
  /** Substitute sample content for empty fields. */
  fillEmpty: boolean;
}
export type FaceInput = { side: CardSide; typedAnswer?: string; night?: boolean } & (
  | { cardId: number }
  | { note: FaceNote; ordinal?: number; layout?: DraftLayout }
);
interface Template {
  /** Template used to render the question. */
  qfmt: string;
  /** Template used to render the answer. */
  afmt: string;
  /** Zero-based position in Anki's stored order. */
  ord: number;
}
export interface Model {
  /** Field definitions in stored ordinal order. */
  flds: { name: string; font: string; size: number }[];
  /** Styles shared by the card templates. */
  css: string;
  /** Note type code distinguishing standard and cloze models. */
  type: number;
  /** Card templates in note type order. */
  tmpls: Template[];
  /** Render LaTeX expressions as SVG. */
  latexsvg: boolean;
  /** LaTeX preamble inserted before each expression. */
  latexPre: string;
  /** LaTeX suffix inserted after each expression. */
  latexPost: string;
}
interface Card {
  /** Identifier of the underlying note. */
  noteId: string;
  /** Identifier of the deck in the collection. */
  deckId: string;
  /** Home deck recorded before filtered study. */
  originalDeckId: string;
  /** Card ordinal within the note. */
  templateIdx: number;
}
export function legacy<T>(core: CoreCollection, method: string, params: object): T {
  const { json } = core.invoke<{ json: string }>(method, params);
  return JSON.parse(Buffer.from(json, "base64").toString("utf8"));
}
interface DeckAudioConfig {
  /** Seconds before the automatic question action. */
  secondsToShowQuestion?: number;
  /** Seconds before the automatic answer action. */
  secondsToShowAnswer?: number;
  /** Action taken when the question timer expires. */
  questionAction?: number;
  /** Action taken when the answer timer expires. */
  answerAction?: number;
  /** Delay automatic advancement until playback finishes. */
  waitForAudio?: boolean;
  /** Timing settings used during review. */
  timer?: number;
  /** Freeze the displayed timer when the answer appears. */
  stopTimerOnAnswer?: boolean;
  /** Maximum time recorded for a review. */
  maxTaken?: number;
  /** Identifier of the deck options preset. */
  conf?: string | number;
  /** Automatically play media on reveal. */
  autoplay?: boolean;
  /** Include question audio when replaying the answer. */
  replayq?: boolean;
}
export function deckConfig(core: CoreCollection, deckId: string | number) {
  const deck = legacy<DeckAudioConfig>(core, "GetDeckLegacy", { did: deckId });
  if (!deck.conf) return deck;
  try {
    return legacy<DeckAudioConfig>(core, "GetDeckConfigLegacy", { dcid: deck.conf });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ANKI_NOT_FOUND_ERROR" || Number(deck.conf) === 1)
      throw error;
    return legacy<DeckAudioConfig>(core, "GetDeckConfigLegacy", { dcid: 1 });
  }
}
function noteForFace(core: CoreCollection, input: FaceInput) {
  if ("note" in input) return { note: input.note, ord: input.ordinal ?? 0, deckId: 1 };
  const card = core.invoke<Card>("GetCard", { cid: input.cardId });
  const note = core.invoke<FaceNote>("GetNote", { nid: card.noteId });
  return {
    note,
    ord: card.templateIdx,
    deckId: Number(card.originalDeckId) ? card.originalDeckId : card.deckId,
  };
}
export function faceContext(core: CoreCollection, input: FaceInput) {
  const { note, ord, deckId } = noteForFace(core, input);
  const model = legacy<Model>(core, "GetNotetypeLegacy", { ntid: note.notetypeId });
  const saved = model.tmpls[model.type === 1 ? 0 : ord];
  const draft = "note" in input ? input.layout : undefined;
  const template = draft
    ? { ...(saved ?? model.tmpls[0]), name: draft.name, qfmt: draft.front, afmt: draft.back, ord }
    : saved;
  if (!template || !Number.isInteger(ord) || ord < 0 || ord > 65535)
    throw Error("Invalid card template ordinal.");
  const config = deckConfig(core, deckId);
  return {
    note,
    ord,
    model,
    template,
    autoplay: config.autoplay ?? true,
    replayQuestionOnAnswer: config.replayq ?? true,
  };
}
export type FaceContext = ReturnType<typeof faceContext>;
