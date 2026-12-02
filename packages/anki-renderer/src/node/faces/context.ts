import type { CoreCollection } from "@orbit/anki-core";
import type { CardSide } from "../../types.ts";

export interface FaceNote {
  notetypeId: string | number;
  fields: string[];
}
interface DraftLayout {
  name: string;
  front: string;
  back: string;
  css: string;
  fillEmpty: boolean;
}
export type FaceInput = { side: CardSide; typedAnswer?: string; night?: boolean } & (
  | { cardId: number }
  | { note: FaceNote; ordinal?: number; layout?: DraftLayout }
);
interface Template {
  qfmt: string;
  afmt: string;
  ord: number;
}
export interface Model {
  flds: { name: string; font: string; size: number }[];
  css: string;
  type: number;
  tmpls: Template[];
  latexsvg: boolean;
  latexPre: string;
  latexPost: string;
}
interface Card {
  noteId: string;
  deckId: string;
  originalDeckId: string;
  templateIdx: number;
}
export function legacy<T>(core: CoreCollection, method: string, params: object): T {
  const { json } = core.invoke<{ json: string }>(method, params);
  return JSON.parse(Buffer.from(json, "base64").toString("utf8"));
}
interface DeckAudioConfig {
  secondsToShowQuestion?: number;
  secondsToShowAnswer?: number;
  questionAction?: number;
  answerAction?: number;
  waitForAudio?: boolean;
  timer?: number;
  stopTimerOnAnswer?: boolean;
  maxTaken?: number;
  conf?: string | number;
  autoplay?: boolean;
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
