import type { CoreCollection } from "@orbit/anki-core";
import { faceContext } from "./context.ts";
import { renderLatex } from "./latex.ts";
import { extractAudio, partialRender } from "./render-nodes.ts";
import { typedFace } from "./typed-answer.ts";

export function renderCardContent(
  core: CoreCollection,
  cardId: number,
  {
    browser,
    typedAnswer,
    includeFrontSide = true,
  }: { browser: boolean; typedAnswer?: string; includeFrontSide?: boolean },
) {
  const partial = partialRender(core, "RenderExistingCard", { cardId, browser });
  const front = extractAudio(core, partial.questionNodes);
  const back = extractAudio(core, partial.answerNodes, includeFrontSide ? front.text : "");
  let question = front.text,
    answer = back.text;
  if (
    !browser &&
    (typedAnswer !== undefined || /\[(?:latex|[$]{1,2})\]/i.test(question + answer))
  ) {
    const ctx = faceContext(core, { cardId, side: "question" });
    question = renderLatex(core, ctx.model, question);
    answer = renderLatex(core, ctx.model, answer);
    if (typedAnswer !== undefined) {
      answer = typedFace(core, ctx, question, answer, typedAnswer);
      question = typedFace(core, ctx, question, undefined, typedAnswer);
    }
  }
  return {
    question,
    answer,
    templateError: partial.templateError ?? false,
    audio: { question: front.audio, answer: back.audio },
  };
}

/** Anki's browser templates can differ from what a learner sees during review. */
export function renderBrowserFaces(core: CoreCollection, cardId: number) {
  const { question, answer } = renderCardContent(core, cardId, { browser: true });
  return { question, answer };
}
