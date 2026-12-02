import { restoreSounds } from "./sound-tags";
import { request } from "../../lib/api";

export function localImageName(img: Element) {
  const src = img.getAttribute("src");
  if (!src) return null;
  try {
    const name = decodeURIComponent(src);
    return /[/\\:]/.test(name) ||
      name.includes(String.fromCharCode(0)) ||
      name === "." ||
      name === ".."
      ? null
      : name;
  } catch {
    return null;
  }
}

export function prepareImage(img: HTMLImageElement) {
  const name = localImageName(img);
  if (!name) return;
  img.dataset.ankiSource = img.getAttribute("src")!;
  img.removeAttribute("src");
  void request("noteImage", { name }).then(
    ({ url }) => {
      if (url) img.src = url;
    },
    () => {},
  );
}
export function fieldHTML(element: HTMLElement) {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const img of copy.querySelectorAll<HTMLImageElement>("img[data-anki-source]")) {
    img.setAttribute("src", img.dataset.ankiSource!);
    delete img.dataset.ankiSource;
  }
  restoreSounds(copy);
  // Chromium leaves a single break as a caret placeholder after clearing a rich field.
  return copy.innerHTML === "<br>" ? "" : copy.innerHTML;
}
export async function uploadImage(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error("Images must be 8 MiB or smaller.");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(file);
  });
  const { name } = await request("noteImage", { name: file.name, data });
  if (!name) throw new Error("Could not add the image.");
  const img = document.createElement("img");
  img.alt = name;
  img.dataset.ankiSource = encodeURIComponent(name);
  img.src = "data:" + file.type + ";base64," + data;
  return img;
}
