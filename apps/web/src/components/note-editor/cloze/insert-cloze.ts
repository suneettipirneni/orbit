export function insertCloze(field: HTMLElement, range: Range, ordinal: number) {
  const empty = range.collapsed;
  // cloneContents omits the common ancestor. Reinclude inline ancestors so
  // Chromium receives the original emphasis and links when replacing the range.
  let content: Node = range.cloneContents();
  let ancestor = range.commonAncestorContainer;
  if (ancestor.nodeType === Node.TEXT_NODE) ancestor = ancestor.parentNode!;
  while (
    ancestor instanceof HTMLElement &&
    ancestor !== field &&
    getComputedStyle(ancestor).display === "inline"
  ) {
    const inline = ancestor.cloneNode(false);
    inline.appendChild(content);
    content = inline;
    ancestor = ancestor.parentNode!;
  }
  field.focus();
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  const wrapper = document.createElement("div");
  wrapper.append("{{c" + ordinal + "::", content, "}}");
  if (!document.execCommand("insertHTML", false, wrapper.innerHTML))
    throw Error("Could not insert the cloze.");
  if (empty) {
    // Chromium leaves the caret after the inserted text. Place it between the delimiters.
    selection.modify("move", "backward", "character");
    selection.modify("move", "backward", "character");
  }
}
