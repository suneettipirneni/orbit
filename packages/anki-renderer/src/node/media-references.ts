import { decodeEntities } from "./template/html.ts";

export function* fieldMediaReferences(field: string) {
  const tags = /<(?:img|audio|video|object|source)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gis;
  for (const [tag] of field.matchAll(tags)) {
    const match = /\b(?:src|data)=(?:"([^"]+)"|'([^']+)'|([^ >]+))/i.exec(tag);
    if (match) yield decodeEntities(match[1] ?? match[2] ?? match[3]);
  }
  for (const [, name] of field.matchAll(/\[sound:(.+?)\]/gs)) yield decodeEntities(name);
}

export function* staticMediaReferences(model: {
  css: string;
  templates: { front: string; back: string }[];
}) {
  const css =
    /@import\s+(?:"(_[^"]*\.css)"|'(_[^']*\.css)')|url\(\s*(?:"(_[^"]+)"|'(_[^']+)'|(_.+?))\s*\)/gi;
  for (const [, ...groups] of model.css.matchAll(css)) yield groups.find(Boolean)!;
  for (const template of model.templates) {
    for (const side of [template.front, template.back]) {
      const assets = /\[sound:(_[^\]]+)\]|"(_[^"]+)"|'(_[^']+)'|\b(?:src|data)=(_[^ >]+)/g;
      for (const [, ...groups] of side.matchAll(assets)) yield groups.find(Boolean)!;
    }
  }
}

export function modelMediaReferences(model: {
  css?: string;
  tmpls: { qfmt: string; afmt: string }[];
}) {
  return staticMediaReferences({
    css: model.css ?? "",
    templates: model.tmpls.map(({ qfmt, afmt }) => ({ front: qfmt, back: afmt })),
  });
}
