import { blake3 } from "@noble/hashes/blake3.js";
import { clozeFilter } from "./cloze-filter.ts";
import { decodeEntities, stripTags } from "./html.ts";
export { hasClozeNumber } from "./cloze-parser.ts";

interface FilterContext {
  /** Zero-based position in Anki's stored order. */
  ordinal: number;
  /** Which side to display. */
  side: "question" | "answer";
  /** Whether this note type uses cloze deletions. */
  isCloze: boolean;
}

function ruby(text: string, filter: string) {
  return text
    .replaceAll("&nbsp;", " ")
    .replace(/ ?([^ >]+?)\[([^\n]+?)\]/g, (all: string, word: string, reading: string) => {
      if (reading.startsWith("sound:")) return all;
      if (filter === "kanji") return word;
      if (filter === "kana") return reading;
      return `<ruby><rb>${word}</rb><rt>${reading}</rt></ruby>`;
    });
}

function hint(text: string, field: string) {
  if (!/[^\p{White_Space}]/u.test(text)) return text;
  const id = Buffer.from(blake3(Buffer.from(text + field), { dkLen: 8 })).toString("hex");
  return `\n<a class=hint href="#"
onclick="this.style.display='none';
document.getElementById('hint${id}').style.display='block';
return false;" draggable=false>
${field}</a>
<div id="hint${id}" class=hint style="display: none">${text}</div>
`;
}

/** Filters in template order. Card text export uses a full backend render, so
 * desktop add-on filters have no opportunity to transform the field. */
export function applyFieldFilters(
  field: string,
  text: string,
  filters: readonly string[],
  context: FilterContext,
): string {
  if (filters[0] === "type") {
    const qualifier =
      filters.length === 2 && (filters[1] === "cloze" || filters[1] === "nc")
        ? filters[1] + ":"
        : "";
    return `[[type:${qualifier}${field}]]`;
  }
  for (let index = filters.length - 1; index >= 0; index--) {
    const filter = filters[index];
    switch (filter) {
      case "text":
        text = decodeEntities(stripTags(text));
        break;
      case "kana":
      case "kanji":
      case "furigana":
        text = ruby(text, filter);
        break;
      case "hint":
        text = hint(text, field);
        break;
      case "cloze":
      case "cloze-only":
        text = clozeFilter(
          text,
          context.ordinal,
          context.side === "question",
          filter === "cloze-only",
        );
        break;
      case "type":
        text = `[[type:${field}]]`;
        break;
      case "type-nc":
        text = `[[type:nc:${field}]]`;
        break;
      case "type-cloze":
        text = `[[type:cloze:${field}]]`;
        break;
      default:
        if (filter.startsWith("tts "))
          text = `[anki:tts lang=${filter.slice(4)}]${text}[/anki:tts]`;
    }
  }
  return text;
}
