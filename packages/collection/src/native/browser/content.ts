import type { CoreCollection } from "@orbit/anki.js";
import { renderCardContent } from "@orbit/anki.js/node";
import { decodeEntities } from "@orbit/anki.js/node/field-text";
import type { AudioVideoTag } from "@orbit/anki.js/types";
import type { CardInfo } from "@orbit/contracts";
import { line } from "./records.ts";

type Audio = { question: AudioVideoTag[]; answer: AudioVideoTag[] };
type Ref = CardInfo["questionMedia"][number];
const play = /\[anki:play:([qa]):(\d+)\]/g;
function replaceAudio(
  text: string,
  audio: Audio,
  onAudio: (tag: AudioVideoTag) => string,
  unknown?: string,
) {
  return text.replace(play, (marker, side: string, index: string) => {
    const tag = audio[side === "q" ? "question" : "answer"][Number(index)];
    return tag ? onAudio(tag) : (unknown ?? marker);
  });
}
export function gridFaces(core: CoreCollection, id: number, notes: boolean, includeAnswer = true) {
  const { question, answer, audio, templateError } = renderCardContent(core, id, {
    browser: true,
    includeFrontSide: !notes,
  });
  const title = (html: string) =>
    replaceAudio(line(core, html), audio, (tag) =>
      tag.kind === "file" ? "🔉" + tag.filename + "🔉" : "💬" + tag.text + "💬",
    );
  if (!includeAnswer) return { question: title(question), answer: "" };
  if (templateError) return { question: title(question), answer: title(answer) };
  let back = answer;
  if (notes && answer.startsWith(question)) back = answer.slice(question.length);
  if (!notes && question) back = answer.replaceAll(question, "");
  return { question: title(question), answer: title(back) };
}

const elements =
  /<!--[\s\S]*?(?:-->|$)|<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)\s*>|<([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
function mediaReferences(html: string): Ref[] {
  const refs: Ref[] = [];
  for (const [, tag, attributes] of html.matchAll(elements)) {
    if (!tag || !/^(?:img|source|audio|video)$/i.test(tag)) continue;
    const values = new Map<string, string>();
    for (const [, key, quoted, single, bare] of attributes.matchAll(
      /([^\s=/'">]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
    )) {
      values.set(key.toLowerCase(), decodeEntities(quoted ?? single ?? bare ?? ""));
    }
    const src = values.get("src");
    if (!src) continue;
    let name = src;
    try {
      name = decodeURIComponent(src);
    } catch {
      /* Literal percent signs can be part of media filenames. */
    }
    refs.push(
      /[\\/:\0]/.test(name)
        ? { kind: "label", name: values.get("alt") || "External media" }
        : { kind: tag.toLowerCase() === "img" ? "image" : "av", name },
    );
  }
  return refs;
}
function contentSide(core: CoreCollection, html: string, audio: Audio) {
  const media = mediaReferences(html);
  const text = replaceAudio(
    html,
    audio,
    (tag) => {
      media.push(
        tag.kind === "file"
          ? { kind: "av", name: tag.filename }
          : { kind: "label", name: "Text to speech · " + tag.lang },
      );
      return " ";
    },
    " ",
  );
  return {
    text: core.invoke<{ val: string }>("StripHtml", { text, mode: "NORMAL" }).val.trim(),
    media,
  };
}
export function infoSides(core: CoreCollection, id: number, typedAnswer?: string) {
  const raw = renderCardContent(core, id, { browser: false, typedAnswer });
  const divider = /<hr\b(?=[^>]*\s+id\s*=\s*(?:"answer"|'answer'|answer(?=[\s/>])))[^>]*>/i.exec(
    raw.answer,
  );
  const answer = divider ? raw.answer.slice(divider.index + divider[0].length) : raw.answer;
  return {
    front: contentSide(core, raw.question, raw.audio),
    back: contentSide(core, answer, raw.audio),
  };
}
