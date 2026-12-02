import type { CoreCollection } from "@orbit/anki-core";
import type { FaceContext, Model } from "./context.ts";
import { legacy } from "./context.ts";

const stock = new WeakMap<CoreCollection, Map<string, string | null>>();
function signature(css: string, tmpl: Model["tmpls"][number]) {
  return JSON.stringify([css, tmpl.qfmt, tmpl.afmt]);
}
export function stockPresentation(
  core: CoreCollection,
  ctx: FaceContext,
  answer: boolean,
  html: string,
) {
  let signatures = stock.get(core);
  if (!signatures) {
    signatures = new Map();
    for (const kind of [
      "KIND_BASIC",
      "KIND_BASIC_AND_REVERSED",
      "KIND_BASIC_OPTIONAL_REVERSED",
      "KIND_BASIC_TYPING",
      "KIND_CLOZE",
      "KIND_IMAGE_OCCLUSION",
    ]) {
      const model = legacy<Model>(core, "GetStockNotetypeLegacy", { kind });
      const extra = kind === "KIND_CLOZE" ? model.flds[1]!.name : null;
      for (const template of model.tmpls) signatures.set(signature(model.css, template), extra);
    }
    stock.set(core, signatures);
  }
  const field = signatures.get(signature(ctx.model.css, ctx.template));
  if (field === undefined) return null;
  if (field === null) return { kind: "basic" as const };
  const extra = ctx.note.fields[ctx.model.flds.findIndex((f) => f.name === field)];
  return {
    kind: "cloze" as const,
    ...(answer && extra && html.endsWith("<br>\n" + extra) ? { extraLength: extra.length } : {}),
  };
}
