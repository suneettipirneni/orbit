import type { CoreCollection } from "@orbit/anki-core";
import type { FaceContext } from "./context.ts";
import { encodeAttribute } from "../template/html.ts";

const slots = /\[\[type:(.+?)\]\]/g;
export function typedFace(
  core: CoreCollection,
  ctx: FaceContext,
  question: string,
  answer: string | undefined,
  provided: string,
) {
  const first = /\[\[type:(.+?)\]\]/.exec(question);
  const html = answer ?? question;
  if (!first) return answer === undefined ? html : html.replace(slots, "");
  let fieldName = first[1]!;
  const cloze = fieldName.startsWith("cloze:");
  if (cloze) fieldName = fieldName.slice(6);
  const combining = !fieldName.startsWith("nc:");
  if (!combining) fieldName = fieldName.slice(3);
  const index = ctx.model.flds.findIndex((field) => field.name === fieldName);
  const field = ctx.model.flds[index];
  let expected: string | undefined = ctx.note.fields[index];
  if (expected !== undefined && cloze)
    expected =
      core.invoke<{ val: string }>("ExtractClozeForTyping", {
        text: expected,
        ordinal: ctx.ord + 1,
      }).val || undefined;
  if (!field || !expected) {
    const unknown = expected === undefined && answer === undefined;
    const warning = unknown
      ? core.invoke<{ val: string }>("TranslateString", {
          moduleIndex: 33,
          messageIndex: cloze ? 34 : 45,
          args: cloze ? {} : { val: { str: fieldName } },
        }).val
      : "";
    return html.replace(slots, () => warning);
  }
  const font = encodeAttribute(field.font.replaceAll("\\", "\\\\").replaceAll("'", "\\'"));
  const style = `font-family: '${font}'; font-size: ${field.size}px`;
  if (answer === undefined)
    return question.replace(
      slots,
      () =>
        `<center><input type=text id=typeans onkeypress="_typeAnsPress();" style="${style};"></center>`,
    );
  if (!/\[\[type:.+?\]\]/.test(answer)) return answer;
  const comparison = core.invoke<{ val: string }>("CompareAnswer", {
    expected,
    provided,
    combining,
  }).val;
  const divider = "<hr id=answer>";
  const result =
    (answer.includes(divider) ? divider : "") + `<div style="${style}">${comparison}</div>`;
  return answer.replaceAll(divider, "").replace(slots, () => result);
}
