// Mnemosyne's fact-view IDs select one of the foreign note types supported by
// Anki 26.09.4. The vocabulary templates retain Anki's literal nested braces.
const answerSeparator = "\n\n<hr id=answer>\n\n";
const front = {
  name: "Card 1",
  qfmt: "{{Front}}",
  afmt: "{{FrontSide}}" + answerSeparator + "{{Back}}",
};
const back = {
  name: "Card 2",
  qfmt: "{{Back}}",
  afmt: "{{FrontSide}}" + answerSeparator + "{{Front}}",
};

const definitions = {
  FrontOnly: { keys: ["f", "b"], fields: ["Front", "Back"], templates: [front] },
  FrontBack: { keys: ["f", "b"], fields: ["Front", "Back"], templates: [front, back] },
  Vocabulary: {
    keys: ["f", "p_1", "m_1", "n"],
    fields: ["Expression", "Pronunciation", "Meaning", "Notes"],
    templates: [
      {
        name: "Recognition",
        qfmt: "{{Expression}}",
        afmt:
          "{{Expression}}" +
          answerSeparator +
          "{{{{Pronunciation}}}}<br>\n{{{{Meaning}}}}<br>\n{{{{Notes}}}}",
      },
      {
        name: "Production",
        qfmt: "{{Meaning}}",
        afmt:
          "{{Meaning}}" +
          answerSeparator +
          "{{{{Expression}}}}<br>\n{{{{Pronunciation}}}}<br>\n{{{{Notes}}}}",
      },
    ],
  },
  Cloze: {
    keys: ["text"],
    fields: ["Text", "Back Extra"],
    templates: [
      { name: "Cloze", qfmt: "{{cloze:Text}}", afmt: "{{cloze:Text}}<br>\n{{Back Extra}}" },
    ],
  },
};
export type MnemosyneType = keyof typeof definitions;
export function noteType(factId: bigint, view?: string): MnemosyneType {
  if (view === undefined || /^(1\.|1::)/u.test(view)) return "FrontOnly";
  if (/^(2\.|2::)/u.test(view)) return "FrontBack";
  if (/^(3\.|3::)/u.test(view)) return "Vocabulary";
  if (view.startsWith("5.1")) return "Cloze";
  throw Error("Fact " + factId + " has unknown fact view: " + view);
}
export function foreignType(type: MnemosyneType) {
  const { fields, templates } = definitions[type];
  return { name: "Mnemosyne-" + type, fields, templates, is_cloze: type === "Cloze" };
}
export function noteFields(type: MnemosyneType, fields: Map<string, unknown>) {
  return definitions[type].keys.map((key) => {
    const field = fields.has(key) ? fields.get(key) : "";
    if (typeof field !== "string") throw Error("Invalid Mnemosyne text field: " + key);
    return field
      .replace(/\r?\n/g, "<br>")
      .replace(/<(\/?(?:\$\$?|latex))>/gi, "[$1]")
      .replace(/<audio src="([^\n]+?)">(?:<\/audio>)?/g, "[sound:$1]");
  });
}
