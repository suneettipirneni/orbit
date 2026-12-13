import type { CoreCollection } from "@orbit/anki-core";
import type { RenderedFace } from "../../types.ts";
import { faceContext, type FaceInput } from "./context.ts";
import { stockField, stockPresentation } from "./stock.ts";
import { templateFaces } from "./template.ts";
import { typedFace } from "./typed-answer.ts";

export function renderFace(core: CoreCollection, input: FaceInput): RenderedFace {
  if (input.side !== "question" && input.side !== "answer")
    throw Error("Side must be question or answer.");
  const ctx = faceContext(core, input);
  // Match the current draft, including unsaved CSS. A custom layout owns its rendering.
  const field =
    "cardId" in input || input.layout?.css === ctx.model.css ? stockField(core, ctx) : undefined;
  const { question, answer, audio } = templateFaces(core, ctx, input, field !== undefined);
  const html = typedFace(core, ctx, question, answer, input.typedAnswer ?? "");
  const platform =
    process.platform === "darwin" ? "isMac" : process.platform === "win32" ? "isWin" : "isLin";
  const night = input.night ?? false;
  return {
    cardId: "cardId" in input ? input.cardId : 0,
    side: input.side,
    html,
    audio,
    night,
    bodyClass: `card card${ctx.ord + 1} ${platform}${night ? " nightMode night_mode" : ""}`,
    autoplay: ctx.autoplay,
    replayQuestionOnAnswer: ctx.replayQuestionOnAnswer,
    stock: stockPresentation(core, ctx, field, input.side === "answer", html),
  };
}
