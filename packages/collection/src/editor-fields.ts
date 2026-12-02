import { clozeFieldOrdinals, type readEditorNotetype } from "@orbit/anki-renderer/node/template";

export function editorFields(
  model: ReturnType<typeof readEditorNotetype>,
  value: (ordinal: number, sticky: boolean) => string,
) {
  const names = model.fields.map((field) => String(field.name));
  const cloze = model.cloze
    ? clozeFieldOrdinals(model.templates[0]?.front ?? "", names)
    : undefined;
  return model.fields.map((field, ordinal) => ({
    name: names[ordinal],
    html: value(ordinal, field.sticky),
    cloze: cloze?.has(ordinal) ?? false,
    rtl: field.rtl,
    font: field.font,
    size: field.size,
    description: field.description,
    sticky: field.sticky,
    collapsed: field.collapsed,
    plainText: field.plainText,
  }));
}
