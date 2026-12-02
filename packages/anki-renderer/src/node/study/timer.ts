import type { CoreCollection } from "@orbit/anki-core";
import { deckConfig } from "../faces/context.ts";

export function cardTimer(core: CoreCollection, cardId: number) {
  const card = core.invoke<{ deckId: string; originalDeckId: string }>("GetCard", { cid: cardId });
  const config = deckConfig(core, Number(card.originalDeckId) || card.deckId);
  return {
    enabled: Boolean(config.timer),
    stopOnAnswer: config.stopTimerOnAnswer ?? false,
    limitSeconds: config.maxTaken ?? 60,
  };
}

export function cardAutoAdvance(core: CoreCollection, cardId: number) {
  const card = core.invoke<{ deckId: string; originalDeckId: string }>("GetCard", { cid: cardId });
  const config = deckConfig(core, Number(card.originalDeckId) || card.deckId);
  return {
    questionSeconds: config.secondsToShowQuestion ?? 0,
    answerSeconds: config.secondsToShowAnswer ?? 0,
    questionAction: config.questionAction ?? 0,
    answerAction: config.answerAction ?? 0,
    waitForAudio: config.waitForAudio ?? true,
  };
}
