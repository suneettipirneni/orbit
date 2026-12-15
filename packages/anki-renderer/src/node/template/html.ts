import { characterEntitiesHtml4 } from "character-entities-html4";

// Anki decodes a field only when all its references are complete HTML4 entities.
export function decodeEntities(text: string) {
  if (!text.includes("&")) return text;
  let valid = true;
  const decoded = text.replace(
    /&(?:#x([0-9a-fA-F]+);|#([0-9]+);|([a-zA-Z0-9]+);)?/g,
    (
      entity: string,
      hex: string | undefined,
      decimal: string | undefined,
      name: string | undefined,
    ) => {
      if (name && Object.hasOwn(characterEntitiesHtml4, name)) return characterEntitiesHtml4[name];
      if (hex || decimal) {
        const value = hex ? Number.parseInt(hex, 16) : Number(decimal);
        if (value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)) {
          return String.fromCodePoint(value);
        }
      }
      valid = false;
      return entity;
    },
  );
  return valid ? decoded.replaceAll("\u00a0", " ") : text;
}

export function stripTags(text: string) {
  return text.replace(/<!--.*?-->|<style.*?>.*?<\/style>|<script.*?>.*?<\/script>|<.*?>/gis, "");
}

export function encodeAttribute(text: string) {
  const named: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
  return text.replace(
    /[^a-zA-Z0-9\u0100-\uffff]/g,
    (character) =>
      named[character] ??
      "&#x" + character.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0") + ";",
  );
}

export function fieldTextWithMedia(html: string) {
  const tags = /<(?:img|audio|video|object|source)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gis;
  const text = html.replace(tags, (tag) => {
    const attr = /\b(?:src|data)=(?:"([^"]+)"|'([^']+)'|([^ >]+))/i.exec(tag);
    return attr ? " " + (attr[1] ?? attr[2] ?? attr[3]) + " " : tag;
  });
  return decodeEntities(stripTags(text));
}

// Anki accepts only ASCII whitespace and empty br/div tags in this check.
const empty = /^(?:[ \t\n\v\f\r]|<\/?(?:br|div) ?\/?>)*$/i;
export function fieldIsEmpty(value: string) {
  return empty.test(value);
}
