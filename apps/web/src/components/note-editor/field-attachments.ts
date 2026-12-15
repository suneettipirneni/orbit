import { editableFragment } from "./field-format";
import { localImageName } from "./field-images";
import { prepareSounds, restoreSounds } from "./sound-tags";

// Reuse the editor's parser. A filename can also appear in alt text,
// a caption or a URL. Only an actual local image or sound chip is a
// reference. Source-mode HTML stays outside this editing path.
function parse(html: string) {
  const fragment = editableFragment(html);
  if (!fragment) return;
  prepareSounds(fragment);
  const attachments = new Map<string, HTMLElement[]>();
  for (const element of fragment.querySelectorAll<HTMLElement>("img,[data-sound]")) {
    const name = element.dataset.sound ?? localImageName(element);
    if (!name) continue;
    const matches = attachments.get(name) ?? [];
    matches.push(element);
    attachments.set(name, matches);
  }
  return { fragment, attachments };
}

export function fieldFiles(html: string) {
  const parsed = parse(html);
  return parsed ? [...parsed.attachments.keys()] : [];
}

export function relinkField(html: string, original: string, copy: string) {
  const parsed = parse(html);
  if (!parsed) throw Error("Open this field in the rich editor first.");
  const { fragment, attachments } = parsed;
  const matches = attachments.get(original);
  if (!matches) throw Error("This field no longer uses the attachment.");
  for (const element of matches) {
    if (element.dataset.sound) element.dataset.sound = copy;
    else element.setAttribute("src", copy);
  }
  const template = document.createElement("template");
  template.content.append(fragment);
  // Convert every chip back to a literal Anki sound tag before saving.
  restoreSounds(template.content);
  return template.innerHTML;
}
