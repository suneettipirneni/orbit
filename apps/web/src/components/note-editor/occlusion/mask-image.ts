import { request } from "../../../lib/api";
import { localImageName } from "../field-images";
import { useBrowserDetails } from "../../card-browser/use-note-fields";

function imageName(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const img = template.content.querySelector("img");
  return img ? localImageName(img) : null;
}
async function load(name: string | null) {
  if (!name) return null;
  const { url } = await request("noteImage", { name });
  if (!url) throw Error("Could not open this image.");
  const img = new Image();
  img.src = url;
  await img.decode();
  return { url, width: img.naturalWidth, height: img.naturalHeight };
}
export function useMaskImage(html: string) {
  const name = imageName(html);
  const { fields, error } = useBrowserDetails(load, name, name);
  return {
    image: fields,
    error: error || (html && !name ? "Choose a collection image to place masks." : ""),
    name,
  };
}
