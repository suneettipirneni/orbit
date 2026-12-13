import type { CoreCollection } from "@orbit/anki-core";
import type { RenderedFace } from "../../types.ts";
import { faceContext, type FaceInput } from "./context.ts";
import { stockField, stockPresentation } from "./stock.ts";
import { templateFaces } from "./template.ts";
import { typedFace } from "./typed-answer.ts";

export function renderFace(core: CoreCollection, input: FaceInput): RenderedFace {
  return renderFaces(core, input, false).face;
}

// Keep the answer in the trusted host. The question sandbox only receives
// its own HTML and media, even when the two sides share one native render.
export function renderFaces(
  core: CoreCollection,
  input: FaceInput,
  includeAnswer: boolean,
): { face: RenderedFace; answer?: RenderedFace } {
  if (input.side !== "question" && input.side !== "answer")
    throw Error("Side must be question or answer.");
  const ctx = faceContext(core, input);
  // Match the current draft, including unsaved CSS. A custom layout owns its rendering.
  const field =
    "cardId" in input || input.layout?.css === ctx.model.css ? stockField(core, ctx) : undefined;
  const pair = includeAnswer && input.side === "question";
  const { question, answer, audio } = templateFaces(core, ctx, input, field !== undefined, pair);

  const platform =
    process.platform === "darwin" ? "isMac" : process.platform === "win32" ? "isWin" : "isLin";
  const night = input.night ?? false;
  function render(side: RenderedFace["side"]): RenderedFace {
    const html = typedFace(
      core,
      ctx,
      question,
      side === "answer" ? answer : undefined,
      input.typedAnswer ?? "",
    );
    return {
      cardId: "cardId" in input ? input.cardId : 0,
      side,
      html,
      audio: side === "question" ? { question: audio.question, answer: [] } : audio,
      night,
      bodyClass: `card card${ctx.ord + 1} ${platform}${night ? " nightMode night_mode" : ""}`,
      autoplay: ctx.autoplay,
      replayQuestionOnAnswer: ctx.replayQuestionOnAnswer,
      stock: stockPresentation(core, ctx, field, side === "answer", html),
    };
  }
  const face = render(input.side);
  return pair && answer !== undefined ? { face, answer: render("answer") } : { face };
}
