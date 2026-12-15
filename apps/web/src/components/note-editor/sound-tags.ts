const video = /\.(?:mp4|m4v|mov|webm|mkv|avi|ogv)$/i;
export const isVideo = (name: string) => video.test(name);

export function soundChip(name: string) {
  const chip = document.createElement("span");
  chip.className = "sound-chip";
  chip.contentEditable = "false";
  chip.dataset.sound = name;
  chip.setAttribute("role", "button");
  chip.setAttribute("aria-label", "Preview " + name);
  chip.tabIndex = 0;
  chip.textContent = name;
  return chip;
}

export function prepareSounds(fragment: DocumentFragment) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const matches = [...node.data.matchAll(/\[sound:([^\]\r\n]+)\]/gi)];
    if (!matches.length) continue;
    const replacement = document.createDocumentFragment();
    let start = 0;
    for (const match of matches) {
      replacement.append(node.data.slice(start, match.index), soundChip(match[1]));
      start = match.index + match[0].length;
    }
    replacement.append(node.data.slice(start));
    node.replaceWith(replacement);
  }
}

export function restoreSounds(element: HTMLElement) {
  for (const chip of element.querySelectorAll<HTMLElement>("[data-sound]"))
    chip.replaceWith(document.createTextNode("[sound:" + chip.dataset.sound + "]"));
}
