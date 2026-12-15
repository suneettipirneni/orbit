import { mediaAttributes } from "../media-references.ts";
import { decodeEntities, stripTags } from "../template/html.ts";

interface Source {
  flds: { name: string }[];
  tmpls: { qfmt: string; afmt: string; bqfmt?: string; bafmt?: string }[];
}

// Compile once per note type. A deck can have thousands of notes sharing
// the same template. Resolve only the selected rows in the export snapshot.
//
//   <img src="_map-{{Back}}.png"> + Back = Earth -> _map-Earth.png
//
// Globbing _map-*.png would also share maps from unrelated private decks.
// Never run template code or ask an add-on to evaluate an unknown filter.
export function templateFiles(model: Source) {
  const files = new Map<string, (fields: string[]) => string>();
  for (const template of model.tmpls) {
    for (const side of [template.qfmt, template.afmt, template.bqfmt, template.bafmt]) {
      if (!side?.includes("{{")) continue;
      const audio = Array.from(side.matchAll(/\[sound:([^\]]+)\]/g), (match) => match[1]);
      for (const name of [...mediaAttributes(side), ...audio]) {
        const path = /^(_[a-zA-Z0-9_.-]+){{\s*(text:)?([^:{}#^/]+?)\s*}}(\.[a-zA-Z0-9]+)$/.exec(
          name,
        );
        if (!path || path[4].toLowerCase() === ".css") continue;
        const [, prefix, filter, key, extension] = path;
        const ordinal = model.flds.findIndex((field) => field.name === key);
        if (ordinal < 0) continue;
        files.set(name, (fields) => {
          const field = fields[ordinal] ?? "";
          return prefix + decodeEntities(filter ? stripTags(field) : field) + extension;
        });
      }
    }
  }
  return files;
}
