import type { Locator } from "playwright-core";

export async function selectWords(field: Locator, words: string) {
  await field.focus();
  await field.evaluate((element, words) => {
    const start = element.textContent!.indexOf(words);
    if (start === -1) throw Error("Missing test passage");
    const range = document.createRange();
    const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let offset = 0;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const end = offset + node.textContent!.length;
      if (offset <= start && end > start) range.setStart(node, start - offset);
      if (end >= start + words.length) {
        range.setEnd(node, start + words.length - offset);
        break;
      }
      offset = end;
    }
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  }, words);
}
