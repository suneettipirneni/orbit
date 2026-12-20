import { fieldIsEmpty } from "./html.ts";
import { applyFieldFilters, hasClozeNumber } from "./filters.ts";
import {
  blankFront,
  templateError,
  TemplateSyntaxError,
  type ExportRenderDiagnostics,
} from "./diagnostics.ts";
import { parseTemplate } from "./parser.ts";
export { UnsupportedExportRenderError, createExportRenderDiagnostics } from "./diagnostics.ts";

export interface ExportCardInput {
  /** Markup used to generate the question. */
  questionTemplate: string;
  /** Markup used to generate the answer. */
  answerTemplate: string;
  /** Note fields in schema order. */
  fields: Record<string, string>;
  /** Tags included in this export card input. */
  tags: string[];
  /** Name of the note type used for these fields. */
  noteTypeName: string;
  /** The original deck name for a card in a filtered deck; otherwise its current deck. */
  deckName: string;
  /** Name of the card template. */
  templateName: string;
  /** Card ordinal within the note. */
  cardOrdinal: number;
  /** Identifier of the card in the collection. */
  cardId: string | number | bigint;
  /** Number of flags in the current scope. */
  flags: number;
  /** Whether this note type uses cloze deletions. */
  isCloze: boolean;
  /** Language of the collection engine's translated warnings and errors. */
  language?: string;
  /** Additional details for troubleshooting the operation. */
  diagnostics?: ExportRenderDiagnostics;
}

function cardFields(input: ExportCardInput) {
  const fields = new Map(Object.entries(input.fields));
  const special = {
    Tags: input.tags.join(" "),
    Type: input.noteTypeName,
    Deck: input.deckName,
    Subdeck: input.deckName.split("::").at(-1)!,
    CardFlag: "flag" + input.flags,
    Card: input.templateName,
    CardID: String(input.cardId),
    ["c" + (input.cardOrdinal + 1)]: "1",
  };
  for (const [name, value] of Object.entries(special))
    if (!fields.has(name)) fields.set(name, value);
  return fields;
}

function isNumberedConditional(name: string) {
  return /^c\+?\d+$/.test(name) && Number(name.slice(1)) <= 0xffffffff;
}

function renderSide(
  input: ExportCardInput,
  fields: Map<string, string>,
  nonempty: Set<string>,
  front?: string,
) {
  const question = front === undefined;
  const format = question ? input.questionTemplate : input.answerTemplate;
  const context = {
    side: question ? ("question" as const) : ("answer" as const),
    ordinal: input.cardOrdinal,
    isCloze: input.isCloze,
  };
  const output: string[] = [];
  const parents: boolean[] = [];
  let visible = true;
  let hasField = false;
  try {
    for (const token of parseTemplate(format)) {
      switch (token.kind) {
        case "literal":
          if (visible) output.push(token.text);
          break;
        case "section": {
          if (!fields.has(token.name) && !isNumberedConditional(token.name))
            throw new TemplateSyntaxError({
              kind: "missing",
              name: token.name,
              reference: (token.negative ? "^" : "#") + token.name,
            });
          parents.push(visible);
          visible = visible && nonempty.has(token.name) !== token.negative;
          break;
        }
        case "end":
          visible = parents.pop()!;
          break;
        case "field": {
          if (visible && nonempty.has(token.name)) hasField = true;
          if (token.name === "FrontSide") {
            // The complete export renderer always inserts the full front and ignores filters on FrontSide.
            if (visible) output.push(front ?? "");
            break;
          }
          if (token.name === "" && token.filters.length) break;
          const value = fields.get(token.name);
          // The upstream validator checks missing fields even inside hidden conditionals.
          if (value === undefined)
            throw new TemplateSyntaxError({
              kind: "missing",
              name: token.name,
              reference: token.reference,
            });
          if (visible)
            output.push(
              token.filters.length
                ? applyFieldFilters(token.name, value, token.filters, context)
                : value,
            );
          break;
        }
      }
    }
  } catch (error) {
    if (error instanceof TemplateSyntaxError)
      throw templateError(error.problem, question, input.language ?? "en", input.diagnostics);
    throw error;
  }
  return { text: output.join(""), hasField, hasNode: output.length > 0 };
}

/** Render complete Anki export nodes before formatting the HTML/plain TSV fields. */
export function renderExportCard(input: ExportCardInput): { question: string; answer: string } {
  const fields = cardFields(input);
  const nonempty = new Set<string>();
  for (const [name, value] of fields) if (!fieldIsEmpty(value)) nonempty.add(name);
  const front = renderSide(input, fields, nonempty);
  const number = input.cardOrdinal + 1;
  const missingCloze =
    input.isCloze && !Array.from(fields.values()).some((value) => hasClozeNumber(value, number));
  if (missingCloze || (!input.isCloze && !front.hasField)) {
    const warning = blankFront(
      missingCloze ? number : null,
      input.language ?? "en",
      input.diagnostics,
    );
    return { question: front.text + warning, answer: warning };
  }
  if (!front.hasNode) throw Error("should not happen: first node not text");
  return { question: front.text, answer: renderSide(input, fields, nonempty, front.text).text };
}
