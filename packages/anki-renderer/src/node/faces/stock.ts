import type { CoreCollection } from "@orbit/anki-core";
import type { FaceContext, Model } from "./context.ts";
import { legacy } from "./context.ts";
import { extractLatex } from "./latex.ts";

const stock = new WeakMap<CoreCollection, Map<string, string | null>>();
function signature(css: string, tmpl: Model["tmpls"][number]) {
  return JSON.stringify([css, tmpl.qfmt, tmpl.afmt]);
}

// Older Anki exports predate Back Extra, line-height and night-mode styles.
// Match the default layout regardless of the imported note type's name.
const legacyBasicCss =
  ".card{font-family:arial;font-size:20px;text-align:center;color:black;background-color:white;}";
const legacyClozeCss = legacyBasicCss + ".cloze{font-weight:bold;color:blue;}";

function legacyStockField({ model, template }: FaceContext) {
  const css = model.css
    .trim()
    .replace(/\s+/g, " ")
    .replace(/ *([{}:;]) */g, "$1");
  if (model.type === 0 && css === legacyBasicCss) {
    const divider = "{{FrontSide}}\n\n<hr id=answer>\n\n";
    if (
      (template.qfmt === "{{Front}}" && template.afmt === divider + "{{Back}}") ||
      (template.qfmt === "{{Back}}" && template.afmt === divider + "{{Front}}")
    )
      return null;
  }
  if (
    model.type === 1 &&
    css === legacyClozeCss &&
    template.qfmt === "{{cloze:Text}}" &&
    template.afmt === "{{cloze:Text}}<br>\n{{Extra}}"
  )
    return "Extra";
  return undefined;
}

function extraLength(core: CoreCollection, model: Model, html: string, extra: string) {
  if (html.endsWith("<br>\n" + extra)) return extra.length;
  // Anki may have replaced formulas with images or encoded media filenames.
  // Compare the rendered suffix without invoking TeX again or guessing at line breaks.
  const { text } = extractLatex(core, model, extra, true);
  const { val } = core.invoke<{ val: string }>("EncodeIriPaths", { val: text });
  return html.endsWith("<br>\n" + val) ? val.length : 0;
}

// A string names the cloze extra field, null is Basic, undefined is custom.
export function stockField(core: CoreCollection, ctx: FaceContext) {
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
  return field === undefined ? legacyStockField(ctx) : field;
}

export function stockPresentation(
  core: CoreCollection,
  ctx: FaceContext,
  field: string | null | undefined,
  answer: boolean,
  html: string,
) {
  if (field === undefined) return null;
  if (field === null) return { kind: "basic" as const };
  const extra = ctx.note.fields[ctx.model.flds.findIndex((f) => f.name === field)];
  const length = answer && extra && extraLength(core, ctx.model, html, extra);
  return {
    kind: "cloze" as const,
    ...(length ? { extraLength: length } : {}),
  };
}
