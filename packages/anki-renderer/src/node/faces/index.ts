import type { CoreCollection } from "@orbit/anki-core";
import type { RenderedFace } from "../../types.ts";
import { faceContext, type FaceInput } from "./context.ts";
import { stockPresentation } from "./stock.ts";
import { templateFaces } from "./template.ts";
import { typedFace } from "./typed-answer.ts";

export function renderFace(core: CoreCollection, input: FaceInput): RenderedFace {
  if (input.side !== "question" && input.side !== "answer")
    throw Error("Side must be question or answer.");
  const ctx = faceContext(core, input);
  const { question, answer, audio } = templateFaces(core, ctx, input);
  const html = typedFace(core, ctx, question, answer, input.typedAnswer ?? "");
  const platform =
    process.platform === "darwin" ? "isMac" : process.platform === "win32" ? "isWin" : "isLin";
  const night = input.night ?? false;
  // Match the current draft, including unsaved CSS. A custom layout owns its colors.
  const canUseStock = "cardId" in input || input.layout?.css === ctx.model.css;
  return {
    cardId: "cardId" in input ? input.cardId : 0,
    side: input.side,
    html,
    audio,
    night,
    bodyClass: `card card${ctx.ord + 1} ${platform}${night ? " nightMode night_mode" : ""}`,
    autoplay: ctx.autoplay,
    replayQuestionOnAnswer: ctx.replayQuestionOnAnswer,
    stock: canUseStock ? stockPresentation(core, ctx, input.side === "answer", html) : null,
  };
}
