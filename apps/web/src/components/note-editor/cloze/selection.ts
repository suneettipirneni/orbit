import { insertCloze } from "./insert-cloze";

export interface Passage {
  /** Field to display or modify. */
  field: HTMLElement;
  /** Text displayed for this entry. */
  text: string;
  /** Beginning of the selected range. */
  start: number;
  /** Field content with markup preserved. */
  html: string;
}

function crossesAttachment(range: Range) {
  const selector = "img, [data-sound], [contenteditable=false]";
  return (
    range.startContainer.parentElement?.closest(selector) ||
    range.endContainer.parentElement?.closest(selector) ||
    range.cloneContents().querySelector(selector)
  );
}

export function selectedPassage(field: HTMLElement): Passage {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (!range || !field.contains(range.commonAncestorContainer) || !range.toString().trim())
    throw Error("Select a sentence in the cloze field first.");
  const text = range.toString();
  if (text.length > 1600) throw Error("Select a shorter passage (up to 1,600 characters).");
  if (crossesAttachment(range)) throw Error("Select text between attachments.");
  const prefix = range.cloneRange();
  prefix.selectNodeContents(field);
  prefix.setEnd(range.startContainer, range.startOffset);
  return { field, text, start: prefix.toString().length, html: field.innerHTML };
}

export function answerIndex(text: string, answer: string) {
  const index = text.indexOf(answer);
  return answer.trim() && index >= 0 && text.indexOf(answer, index + 1) === -1 ? index : -1;
}

export function applySuggestion(passage: Passage, answer: string, ordinal: number) {
  const offset = answerIndex(passage.text, answer);
  const { field } = passage;
  if (offset < 0) throw Error("Choose words that appear exactly once in the passage.");
  if (
    !field.isConnected ||
    !field.isContentEditable ||
    field.closest("[hidden]") ||
    field.innerHTML !== passage.html
  )
    throw Error("The field changed. Select the passage again.");
  const start = passage.start + offset;
  const end = start + answer.length;
  let depth = 0;
  for (const token of (field.textContent ?? "").matchAll(/\{\{c\d+(?:,\d+)*::|\}\}/gi)) {
    if (token.index >= end) break;
    if (token.index + token[0].length > start)
      throw Error("Choose an answer outside existing cloze markup.");
    depth = token[0] === "}}" ? Math.max(0, depth - 1) : depth + 1;
  }
  if (depth || /\{\{|\}\}|::/.test(answer))
    throw Error("Choose an answer outside existing cloze markup.");
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let position = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = position + (node as Text).length;
    if (start >= position && start < next) range.setStart(node, start - position);
    if (end > position && end <= next) {
      range.setEnd(node, end - position);
      break;
    }
    position = next;
  }
  if (range.toString() !== answer) throw Error("Select the passage again.");
  const fragment = range.cloneContents();
  if (fragment.querySelector("br, div, p, li") || crossesAttachment(range))
    throw Error("Choose an answer within one line of editable text.");
  insertCloze(field, range, ordinal);
}
