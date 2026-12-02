import { insertCloze } from "./cloze/insert-cloze";
import { localImageName } from "./field-images";

const inlineTags = new Set([
  "B",
  "STRONG",
  "I",
  "EM",
  "U",
  "S",
  "SUB",
  "SUP",
  "BR",
  "DIV",
  "P",
  "UL",
  "OL",
  "LI",
]);
export function validLink(value: string) {
  try {
    return ["https:", "http:", "mailto:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}
export function editableFragment(html: string): DocumentFragment | null {
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const el of template.content.querySelectorAll("*")) {
    if (el.namespaceURI !== "http://www.w3.org/1999/xhtml") return null;
    if (
      el.tagName === "A" &&
      el.attributes.length === 1 &&
      validLink(el.getAttribute("href") || "")
    )
      continue;
    if (
      el.tagName === "IMG" &&
      localImageName(el) &&
      el.getAttributeNames().every((a) => ["src", "alt", "title", "width", "height"].includes(a))
    )
      continue;
    if (!inlineTags.has(el.tagName) || el.attributes.length) return null;
  }
  return template.content;
}
export type Format =
  | "bold"
  | "italic"
  | "underline"
  | "insertUnorderedList"
  | "insertOrderedList"
  | "cloze"
  | "repeatCloze"
  | "math";
export function nextClozeNumber(values: string[]) {
  let highest = 0;
  for (const value of values) {
    for (const match of value.matchAll(/\{\{c(\d+(?:,\d+)*)::/gi)) {
      for (const number of match[1].split(",")) highest = Math.max(highest, Number(number));
    }
  }
  return highest + 1;
}
export function formatField(element: HTMLElement, format: Format, values: string[]) {
  element.focus();
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (!range || !element.contains(range.commonAncestorContainer)) return;
  if (format === "cloze" || format === "repeatCloze") {
    const next = nextClozeNumber(values);
    insertCloze(element, range, format === "repeatCloze" ? Math.max(1, next - 1) : next);
  } else if (format === "math")
    document.execCommand("insertText", false, "\\(" + range.toString() + "\\)");
  else document.execCommand(format);
}
