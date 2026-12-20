import type { CoreCollection } from "@orbit/anki.js";
import type { AudioVideoTag } from "../../types.ts";

type TemplateNode = { text: string } | { replacement: { fieldName: string; currentText: string } };
export interface PartialRender {
  /** Failure while rendering the template. */
  templateError?: boolean;
  /** Partially rendered question awaiting template filters. */
  questionNodes: TemplateNode[];
  /** Partially rendered answer awaiting template filters. */
  answerNodes: TemplateNode[];
  /** Styles shared by the card templates. */
  css: string;
}
type AvTag =
  | { soundOrVideo: string }
  | {
      tts: {
        fieldText: string;
        voices: string[];
        lang: string;
        speed: number;
        otherArgs: string[];
      };
    };
export function extractAudio(core: CoreCollection, nodes: TemplateNode[], front?: string) {
  const text = nodes
    .map((node) => {
      if ("text" in node) return node.text;
      return node.replacement.fieldName === "FrontSide" && front !== undefined
        ? front
        : node.replacement.currentText;
    })
    .join("");
  // Every Anki directive and sound tag starts with an opening bracket.
  // Inspect the assembled side because tags can span template nodes.
  if (!text.includes("[")) return { text, audio: [] as AudioVideoTag[] };
  const result = core.invoke<{ text: string; avTags: AvTag[] }>("ExtractAvTags", {
    text,
    questionSide: front === undefined,
  });
  const audio = result.avTags.map((tag): AudioVideoTag => {
    if ("soundOrVideo" in tag) return { kind: "file", filename: tag.soundOrVideo };
    const { fieldText: text, lang, voices, speed, otherArgs: args } = tag.tts;
    return { kind: "tts", text, lang, voices, speed, args };
  });
  return { text: result.text, audio };
}

/** Anki displays a localized template error on both card faces. Database errors still propagate. */
export function partialRender(
  core: CoreCollection,
  method: "RenderExistingCard" | "RenderUncommittedCardLegacy",
  input: object,
): PartialRender {
  try {
    return core.invoke<PartialRender>(method, { ...input, partialRender: true });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      (error as NodeJS.ErrnoException).code !== "ANKI_TEMPLATE_PARSE"
    )
      throw error;
    const nodes = [{ text: error.message }];
    return { questionNodes: nodes, answerNodes: nodes, css: "", templateError: true };
  }
}
