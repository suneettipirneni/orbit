import { decodeEntities, stripTags } from "@orbit/anki-renderer/node/field-text";

export function exportField(field: string, html: boolean, answerSide = false) {
  let content = field.replace(/<style>.*?<\/style>|\[\[type:[^\]]+\]\]/gis, "");
  if (answerSide) content = content.replace(/^.*<hr id=answer>\n*/is, "");
  if (html) return content;
  const plain = content.replace(/<br\s*\/?>|<div>|\n/gi, " ").replace(/\[sound:[^\]]+\]/g, "");
  return decodeEntities(stripTags(plain)).replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
}

export function tsvRecord(columns: string[]) {
  if (columns.length === 1 && columns[0] === "") return '""\n';
  return (
    columns
      .map((value) => (/[#\t\r\n"]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value))
      .join("\t") + "\n"
  );
}
