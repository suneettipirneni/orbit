import type { CoreCollection } from "@orbit/anki-core";
import { extractAudio, partialRender } from "./render-nodes.ts";
import type { FaceContext, FaceInput } from "./context.ts";
import { renderLatex } from "./latex.ts";

function playButton(command: string) {
  return `<a class="replay-button soundLink" href=# onclick="pycmd('${command}'); return false;" draggable="false"><svg class="playImage" viewBox="0 0 64 64" version="1.1"><circle cx="32" cy="32" r="29" /><path d="M56.502,32.301l-37.502,20.101l0.329,-40.804l37.173,20.703Z" /></svg></a>`;
}
export function templateFaces(
  core: CoreCollection,
  ctx: FaceContext,
  input: FaceInput,
  stock: boolean,
  includeAnswer = false,
) {
  const partial =
    "cardId" in input
      ? partialRender(core, "RenderExistingCard", {
          cardId: input.cardId,
          browser: false,
        })
      : partialRender(core, "RenderUncommittedCardLegacy", {
          note: ctx.note,
          cardOrd: ctx.ord,
          template: Buffer.from(JSON.stringify({ ...ctx.template, ord: ctx.ord })).toString(
            "base64",
          ),
          fillEmpty: input.layout?.fillEmpty ?? false,
        });
  const front = extractAudio(core, partial.questionNodes);
  // RenderExistingCard already returned both sets of nodes. Keep typed
  // comparisons and potentially expensive TeX compilation on the reveal path.
  const pair = includeAnswer && !/\[\[type:/.test(front.text);
  const back =
    input.side === "answer" || pair
      ? extractAudio(core, partial.answerNodes, front.text)
      : undefined;
  const hidden = core.invoke<{ val: boolean }>("GetConfigBool", {
    key: "HIDE_AUDIO_PLAY_BUTTONS",
  }).val;
  function prepare(text: string) {
    const styled = `<style>${"note" in input && input.layout ? input.layout.css : partial.css}</style>${renderLatex(core, ctx.model, text, stock)}`;
    const encoded = core.invoke<{ val: string }>("EncodeIriPaths", { val: styled }).val;
    return encoded.replace(/\[anki:(play:[qa]:\d+)\]/g, (_, command: string) =>
      hidden ? "" : playButton(command),
    );
  }
  return {
    question: prepare(front.text),
    answer:
      back && (!pair || !/\[(?:latex|[$]{1,2})\]/i.test(back.text))
        ? prepare(back.text)
        : undefined,
    audio: { question: front.audio, answer: back?.audio ?? [] },
  };
}
