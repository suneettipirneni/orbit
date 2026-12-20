import { textGeometry, escapeMaskText, unescapeMaskText } from "./mask-text.ts";
import { polygonBox, type Point } from "./polygon.ts";
export type Shape = "rect" | "ellipse" | "polygon" | "text";
export interface Box {
  /** Horizontal coordinate. */
  x: number;
  /** Vertical coordinate. */
  y: number;
  /** Width of the bounding box. */
  w: number;
  /** Height of the bounding box. */
  h: number;
  /** Rotation applied to the selected shape. */
  angle?: number;
  /** Coordinates defining the shape. */
  points?: Point[];
  /** Text displayed for this entry. */
  text?: string;
  /** Font size used when laying out the box. */
  fs?: number;
  /** Factor applied to the displayed dimensions. */
  scale?: number;
  /** Color used for the interior of the shape. */
  fill?: string;
}
export interface Mask extends Box {
  /** Zero-based position in Anki's stored order. */
  ordinal: number;
  /** Positions in the original card or field order. */
  ordinals: number[];
  /** Geometry of the annotation. */
  shape: Shape;
  /** Beginning of the selected range. */
  start: number;
  /** End of the selected range. */
  end: number;
  /** Opaque value identifying the current operation. */
  token: string;
}
const maskTokens = /\{\{c([\d,]+)::image-occlusion:([^:}]+)((?:[^}]|}(?!}))*?)\}\}/gi;
// Escaped colons are part of a property value, including imported text labels.
const properties = /:([^:=]+)=((?:\\.|[^:\\])*)/g;
export function setCovered(source: string, covered: boolean) {
  return source.replace(maskTokens, (_token, groups, shape, body: string) => {
    const rest = body.replace(properties, (original, key) => (key === "oi" ? "" : original));
    return "{{c" + groups + "::image-occlusion:" + shape + rest + (covered ? ":oi=1" : "") + "}}";
  });
}
export function readMasks(source: string, image = { width: 1000, height: 1000 }) {
  const masks: Mask[] = [];
  let other = 0,
    covered = 0,
    total = 0;
  const ordinals = new Set<number>();
  // Keep offsets into the original field. Editing one mask must preserve the
  // other shapes, cloze groups, escaped properties, and surrounding HTML.
  for (const match of source.matchAll(maskTokens)) {
    const shape = match[2];
    const props = Object.fromEntries(
      Array.from(match[3].matchAll(properties), (p) => [p[1], p[2]]),
    );
    total++;
    if (props.oi === "1") covered++;
    for (const n of match[1].split(",").map(Number)) if (n > 0) ordinals.add(n);
    const x = Number(props.left ?? 0),
      y = Number(props.top ?? 0);
    const polygon =
      shape === "polygon"
        ? polygonBox(
            (props.points ?? "")
              .trim()
              .split(/\s+/)
              .map((pair) => {
                const values = pair.split(",");
                return { x: values.length === 2 ? Number(values[0]) : NaN, y: Number(values[1]) };
              }),
          )
        : undefined;
    const text = shape === "text" ? unescapeMaskText(props.text ?? "") : undefined;
    const fs = Number(props.fs ?? 40 / image.height),
      scale = Number(props.scale ?? 1);
    const textSize =
      shape === "text" ? textGeometry(text!, fs, scale, image.width, image.height) : undefined;
    const w = textSize
      ? textSize.w
      : polygon
        ? polygon.w
        : shape === "rect"
          ? Number(props.width)
          : 2 * Number(props.rx);
    const h = textSize
      ? textSize.h
      : polygon
        ? polygon.h
        : shape === "rect"
          ? Number(props.height)
          : 2 * Number(props.ry);
    if (
      (shape !== "rect" && shape !== "ellipse" && shape !== "polygon" && shape !== "text") ||
      !/^\d+(?:,\d+)*$/.test(match[1]) ||
      !Number.isFinite(Number(props.angle ?? 0)) ||
      ![x, y, w, h].every(Number.isFinite) ||
      w <= 0 ||
      h <= 0
    ) {
      other++;
      continue;
    }
    masks.push({
      shape,
      ...(text !== undefined ? { text, fs, scale, fill: props.fill ?? "#000000" } : {}),
      ...(polygon ? { points: polygon.points } : {}),
      ...(props.angle === undefined ? {} : { angle: (Number(props.angle) % 10000) * 0.036 }),
      ordinal: Number(match[1].split(",")[0]),
      ordinals: [...new Set(match[1].split(",").map(Number))],
      x,
      y,
      w,
      h,
      start: match.index,
      end: match.index + match[0].length,
      token: match[0],
    });
  }
  return { masks, other, total, covered, ordinals: [...ordinals].sort((a, b) => a - b) };
}
const decimal = (n: number) => String(Number(n.toFixed(4)));
const propertyValue = (value: number | string) =>
  typeof value === "number" ? decimal(value) : value;
function dimensions(shape: Shape, box: Box): Record<string, number | string> {
  return {
    left: box.x,
    top: box.y,
    ...(box.angle === undefined ? {} : { angle: Math.round((box.angle % 360) / 0.036) }),
    ...(shape === "text"
      ? {
          text: escapeMaskText(box.text ?? ""),
          fs: box.fs ?? 0.04,
          scale: box.scale ?? 1,
          ...(box.fill ? { fill: box.fill } : {}),
        }
      : shape === "polygon"
        ? {
            points: (box.points ?? [])
              .map((p) => decimal(p.x * box.w) + "," + decimal(p.y * box.h))
              .join(" "),
          }
        : shape === "rect"
          ? { width: box.w, height: box.h }
          : { rx: box.w / 2, ry: box.h / 2 }),
  };
}
export function appendMask(
  source: string,
  shape: Shape,
  ordinal: number,
  box: Box,
  hideOthers: boolean,
) {
  const properties = Object.entries(dimensions(shape, box))
    .map(([key, n]) => ":" + key + "=" + propertyValue(n))
    .join("");
  return (
    source +
    "{{c" +
    ordinal +
    "::image-occlusion:" +
    shape +
    properties +
    (hideOthers ? ":oi=1" : "") +
    "}}<br>"
  );
}
export function replaceMask(source: string, mask: Mask, box?: Box) {
  if (!box)
    return source.slice(0, mask.start) + source.slice(mask.end).replace(/^<br\s*\/?\s*>/i, "");
  const values = new Map(Object.entries(dimensions(mask.shape, box)));
  if (
    mask.shape === "polygon" &&
    box.w === mask.w &&
    box.h === mask.h &&
    box.points === mask.points
  )
    values.delete("points");
  if (mask.shape === "text") {
    for (const key of ["text", "fs", "scale", "fill"] as const)
      if (box[key] === mask[key]) values.delete(key);
  }
  const token = mask.token.replace(maskTokens, (original, _groups, _shape, body: string) => {
    const prefix = original.slice(0, original.length - body.length - 2);
    const updated = body.replace(properties, (raw, key, previous) => {
      const next = values.get(key);
      if (next === undefined) return raw;
      values.delete(key);
      return (typeof next === "number" ? Number(previous) === next : previous === next)
        ? raw
        : ":" + key + "=" + propertyValue(next);
    });
    const added = Array.from(values, ([key, n]) => ":" + key + "=" + propertyValue(n)).join("");
    return prefix + updated + added + "}}";
  });
  return source.slice(0, mask.start) + token + source.slice(mask.end);
}
export function moveBox(box: Box, dx: number, dy: number): Box {
  return {
    ...box,
    x: Math.max(0, Math.min(1 - box.w, box.x + dx)),
    y: Math.max(0, Math.min(1 - box.h, box.y + dy)),
  };
}
export function resizeBox(box: Box, dx: number, dy: number): Box {
  return {
    ...box,
    w: Math.max(0.001, Math.min(1 - box.x, box.w + dx)),
    h: Math.max(0.001, Math.min(1 - box.y, box.h + dy)),
  };
}

export function resizeRotatedBox(
  box: Box,
  dx: number,
  dy: number,
  width: number,
  height: number,
): Box {
  const angle = ((box.angle ?? 0) * Math.PI) / 180;
  return resizeBox(
    box,
    (dx * width * Math.cos(angle) + dy * height * Math.sin(angle)) / width,
    (-dx * width * Math.sin(angle) + dy * height * Math.cos(angle)) / height,
  );
}

export function maskAssignment(mask: Mask) {
  const cards = mask.ordinals.filter((n) => n > 0);
  return cards.length
    ? `${cards.length === 1 ? "Card" : "Cards"} ${cards.join(", ")}`
    : "Annotation";
}

export function assignMask(source: string, mask: Mask, ordinals: number[]) {
  const cards = [...new Set(ordinals)].sort((a, b) => a - b);
  if (!cards.length || cards.some((n) => !Number.isInteger(n) || n < 0 || n > 65535)) return source;
  if (cards.includes(0) && cards.length !== 1) return source;
  const token = mask.token.replace(/^\{\{c[\d,]+::/, `{{c${cards.join(",")}::`);
  return source.slice(0, mask.start) + token + source.slice(mask.end);
}
