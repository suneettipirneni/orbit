import type { CoreCollection } from "@orbit/anki-core";
import { deckConfig } from "../faces/context.ts";

// The queued card already carries both deck IDs. Read its preset once
// per presentation, so edits are still picked up on the next queue read.
export function reviewOptions(
  core: CoreCollection,
  card: { deckId: string; originalDeckId: string },
) {
  const config = deckConfig(core, Number(card.originalDeckId) || card.deckId);
  return {
    timer: {
      enabled: Boolean(config.timer),
      stopOnAnswer: config.stopTimerOnAnswer ?? false,
      limitSeconds: config.maxTaken ?? 60,
    },
    autoAdvance: {
      questionSeconds: config.secondsToShowQuestion ?? 0,
      answerSeconds: config.secondsToShowAnswer ?? 0,
      questionAction: config.questionAction ?? 0,
      answerAction: config.answerAction ?? 0,
      waitForAudio: config.waitForAudio ?? true,
    },
  };
}
