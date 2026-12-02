import { open, unlink } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ImportOptions, TextPreview } from "@orbit/contracts";

const duplicates = ["Update", "Preserve", "Duplicate"] as const;
const scopes = ["Notetype", "NotetypeAndDeck"] as const;

function validate(preview: TextPreview, options: ImportOptions) {
  if (
    !Array.isArray(options.fields) ||
    [options.tagsColumn, ...options.fields].some(
      (column) => !Number.isInteger(column) || column < 0 || column > preview.labels.length,
    )
  )
    throw Error("A mapped column is outside the preview.");
  if (options.deckId === null) {
    if (!preview.deckColumn && !preview.deckName) throw Error("Choose a deck.");
  } else if (!Number.isSafeInteger(options.deckId) || options.deckId <= 0) {
    throw Error("Choose a valid deck.");
  }
  if (options.typeId === null) {
    if (!preview.typeColumn) throw Error("Choose a note type.");
  } else {
    const type = preview.types.find((type) => type.id === options.typeId);
    if (!type) throw Error("The note type changed. Choose the file again.");
    if (!options.fields[0] || options.fields.length !== type.fields.length)
      throw Error("Map the first note field before importing.");
  }
  if (
    !Number.isInteger(options.duplicates) ||
    !duplicates[options.duplicates] ||
    !Number.isInteger(options.scope) ||
    !scopes[options.scope]
  )
    throw Error("Choose a valid duplicate policy and match scope.");
}

// Rust parses decimal deck/type references as signed 64-bit IDs, including
// values outside JavaScript's safe-integer range. A JSON string denotes a name.
function nameOrId(text: string) {
  const integer = /^([+-]?)0*(\d{1,19})$/.exec(text);
  if (!integer) return text;
  const id = BigInt(integer[1] + integer[2]);
  if (id < -(1n << 63n) || id >= 1n << 63n) return text;
  return (JSON as JSON & { rawJSON(value: string): object }).rawJSON(String(id));
}

function escapeField(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#x27;")
    .replaceAll("\n", "<br>");
}

function globalTags(value: string) {
  return value.split(/[ \u3000]+/).filter(Boolean);
}

export async function writeMappedNotes(
  outputNewPath: string,
  rows: AsyncIterable<string[]>,
  preview: TextPreview,
  options: ImportOptions,
): Promise<void> {
  validate(preview, options);
  const deckColumn = options.deckId === null ? preview.deckColumn : 0;
  const typeColumn = options.typeId === null ? preview.typeColumn : 0;
  const metadataColumns = new Set([deckColumn, typeColumn, preview.guidColumn, options.tagsColumn]);
  const html = preview.fixedHtml ? preview.defaults.html : options.html;
  const header = {
    default_deck: options.deckId ?? (deckColumn ? "" : preview.deckName),
    default_notetype: options.typeId ?? "",
    dupe_resolution: duplicates[options.duplicates],
    match_scope: scopes[options.scope],
    global_tags: globalTags(options.tags),
    updated_tags: globalTags(options.updatedTags),
  };
  async function* serialize() {
    yield JSON.stringify(header).slice(0, -1) + ',"notes":[';
    let first = true;
    for await (const row of rows) {
      const values = typeColumn
        ? row.filter((_, index) => !metadataColumns.has(index + 1))
        : options.fields.map((column) => (column ? (row[column - 1] ?? null) : null));
      const note = {
        deck: nameOrId(row[deckColumn - 1] ?? ""),
        notetype: nameOrId(row[typeColumn - 1] ?? ""),
        guid: row[preview.guidColumn - 1] ?? "",
        fields: html ? values : values.map((value) => (value === null ? null : escapeField(value))),
        tags: row[options.tagsColumn - 1]?.split(/\p{White_Space}+/u).filter(Boolean) ?? null,
      };
      yield (first ? "" : ",") + JSON.stringify(note);
      first = false;
    }
    yield "]}";
  }

  const file = await open(outputNewPath, "wx", 0o600);
  try {
    await pipeline(Readable.from(serialize()), file.createWriteStream());
  } catch (error) {
    await file.close();
    await unlink(outputNewPath);
    throw error;
  }
}
