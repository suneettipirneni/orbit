import { encodeAttribute } from "./html.ts";

const shapes = new Set(["rect", "ellipse", "polygon", "text"]);
const always = new Set(["left", "top", "angle", "fill"]);
const nonzero = new Set(["width", "height", "rx", "ry", "scale"]);

function shapeProperty(name: string, value: string) {
  if (!value) return "";
  if (name === "points") {
    value = value
      .split(" ")
      .filter((pair) => pair.includes(","))
      .join(" ");
    if (!value) return "";
  } else if (name === "oi") name = "occludeInactive";
  else if (name === "fs") name = "font-size";
  else if (name === "text") value = encodeAttribute(value);
  else if (!always.has(name) && !(nonzero.has(name) && value !== "0")) return "";
  return `data-${name}="${value}" `;
}

export function renderMask(source: string, ordinals: number[], active: boolean, question: boolean) {
  const colon = source.indexOf(":");
  const shape = source.slice(0, colon);
  let attributes = colon !== -1 && shapes.has(shape) ? `data-shape="${shape}" ` : "";
  const property = /:([^=]+)=((?:[^:\\]|\\[:\\])+)/y;
  property.lastIndex = colon;
  if (colon >= 0) {
    for (let item; (item = property.exec(source));) {
      if (source[property.lastIndex] === "\\") break;
      attributes += shapeProperty(item[1], item[2].replace(/\\([:\\])/g, "$1"));
    }
  }
  const kind =
    (question && active) || ordinals.includes(0)
      ? "cloze"
      : active
        ? "cloze-highlight"
        : "cloze-inactive";
  return `<div class="${kind}" data-ordinal="${ordinals.join(",")}" ${attributes}></div>`;
}
