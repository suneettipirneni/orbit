import { foldAnkiName, normalizeAnkiDeckName } from "@orbit/anki-renderer/node";
import type { TextImportContext, TextPreview } from "@orbit/contracts";
import { fieldTextWithMedia } from "@orbit/anki-renderer/node/field-text";
import {
  delimiterNames,
  delimiters,
  iterateTextRows,
  parseColumnLabels,
  readHeader,
} from "./reader.ts";

type Metadata = Omit<TextPreview, "token" | "name" | "bytes" | "modified">;

function previewField(field: string, html: boolean) {
  if (html) {
    const text = field
      .replace(/<br\s*\/?>|<div>|\n/gi, " ")
      .replace(/\[\[type:[^\]]+\]\]/g, "")
      .replace(/\[sound:([^\]]+)\]/g, "$1");
    field = fieldTextWithMedia(text).replace(/^\p{White_Space}+|\p{White_Space}+$/gu, "");
  }
  // The 80-character cutoff counts Unicode scalar values, not UTF-16 units.
  let preview = "";
  let length = 0;
  for (const char of field) {
    if (length++ === 80) break;
    preview += char;
  }
  return preview;
}

function lookup(value: string, choices: { id: number; name: string }[], deck: boolean) {
  const parsed = /^([+-]?)0*(\d{1,19})$/.exec(value);
  if (parsed) {
    const integer = BigInt(parsed[1] + parsed[2]);
    if (integer >= -(1n << 63n) && integer < 1n << 63n) {
      const found = choices.find((choice) => BigInt(choice.id) === integer);
      if (found) return found.id;
      value = String(integer);
    }
  }
  function key(name: string) {
    return foldAnkiName(deck ? normalizeAnkiDeckName(name) : name);
  }
  const wanted = key(value);
  return choices.find((choice) => key(choice.name) === wanted)?.id;
}

function readDirective(line: string, first: boolean, meta: Metadata, context: TextImportContext) {
  if (first && line.startsWith("tags:")) line = "#" + line;
  const colon = line.indexOf(":");
  if (colon < 0) return;
  const key = line.slice(1, colon).trim().toLowerCase();
  const value = line.slice(colon + 1);
  // A spreadsheet can append empty cells to a directive. Anki accepts a
  // literal punctuation delimiter as the first character before trimming.
  const scalar = value.match(/^[\s\S][a-zA-Z0-9]*/u)?.[0] ?? "";
  const column = /^\+?\d+$/.test(scalar.trim()) ? Number(scalar.trim()) : NaN;
  const validColumn = Number.isInteger(column) && column <= 0xffffffff;
  const defaults = meta.defaults;
  switch (key) {
    case "separator": {
      const index = delimiters.findIndex(
        (char, i) => char === scalar || delimiterNames[i] === scalar.trim().toLowerCase(),
      );
      if (index >= 0) {
        meta.delimiter = index;
        meta.fixedDelimiter = true;
      }
      break;
    }
    case "html":
      if (/^(true|false)$/i.test(scalar)) {
        defaults.html = scalar.toLowerCase() === "true";
        meta.fixedHtml = true;
      }
      break;
    case "tags":
      defaults.tags = value
        .split(/\p{White_Space}+/u)
        .filter(Boolean)
        .join(" ");
      break;
    case "columns":
      meta.labels = parseColumnLabels(value, meta.delimiter);
      break;
    case "deck": {
      const id = lookup(value, context.decks, true);
      if (id !== undefined || value) {
        defaults.deckId = id ?? null;
        meta.deckName = id === undefined ? value : "";
        meta.deckColumn = 0;
      }
      break;
    }
    case "notetype": {
      const id = lookup(value, context.types, false);
      if (id !== undefined) {
        defaults.typeId = id;
        meta.typeColumn = 0;
      }
      break;
    }
    case "deck column":
      if (validColumn) {
        meta.deckColumn = column;
        meta.deckName = "";
        defaults.deckId = null;
      }
      break;
    case "notetype column":
      if (validColumn) {
        meta.typeColumn = column;
        defaults.typeId = null;
      }
      break;
    case "guid column":
      if (validColumn) meta.guidColumn = column;
      break;
    case "tags column":
      if (validColumn) defaults.tagsColumn = column;
      break;
    case "if matches": {
      const policy = ["update current", "keep current", "keep both"].indexOf(value);
      if (policy >= 0) defaults.duplicates = policy;
      break;
    }
    case "match scope": {
      const scope = ["notetype", "notetype + deck"].indexOf(value);
      if (scope >= 0) defaults.scope = scope;
      break;
    }
  }
}

function mapFields(meta: Metadata) {
  const defaults = meta.defaults;
  if (defaults.typeId === null) return;
  const type = meta.types.find((t) => t.id === defaults.typeId);
  if (!type?.fields.length) throw Error("The default note type is unavailable.");
  const reserved = new Set([
    meta.deckColumn,
    meta.typeColumn,
    meta.guidColumn,
    defaults.tagsColumn,
  ]);
  const regular = meta.labels.map((_, i) => i + 1).filter((column) => !reserved.has(column));
  // Anki initializes the first field to column one before applying name matches.
  const labels = new Map(regular.map((column) => [meta.labels[column - 1], column]));
  const named = meta.labels.some((label) => label.length > 0);
  defaults.fields = type.fields.map(
    (name, i) => (named ? labels.get(name) : regular[i]) ?? (i === 0 ? 1 : 0),
  );
  if (!defaults.tagsColumn) {
    const last = defaults.fields.reduce((max, column) => Math.max(max, column), 0);
    defaults.tagsColumn = regular.find((column) => column > last) ?? 0;
  }
}

/** Match the pinned Anki text metadata and the workspace preview representation. */
export async function readTextMetadata(
  path: string,
  context: TextImportContext,
  delimiter?: number,
): Promise<Metadata> {
  if (delimiter !== undefined && !delimiters[delimiter])
    throw Error("Choose a supported text separator.");
  const meta: Metadata = {
    delimiter: 0,
    fixedDelimiter: false,
    fixedHtml: false,
    deckColumn: 0,
    deckName: "",
    typeColumn: 0,
    guidColumn: 0,
    labels: [],
    rows: [],
    types: context.types,
    defaults: {
      deckId: context.defaultDeckId,
      typeId: context.defaultTypeId,
      fields: [],
      tagsColumn: 0,
      html: false,
      duplicates: context.duplicates,
      scope: context.scope,
      tags: "",
      updatedTags: "",
    },
  };
  const guessed = await readHeader(path, (line, first) =>
    readDirective(line, first, meta, context),
  );
  meta.delimiter = delimiter ?? (meta.fixedDelimiter ? meta.delimiter : guessed);
  const raw: string[][] = [];
  for await (const row of iterateTextRows(path, meta.delimiter)) {
    raw.push(row);
    if (raw.length === 5) break;
  }
  if (!raw.length) throw Error("The file you selected is empty.");
  if (!meta.fixedHtml)
    meta.defaults.html = raw.some((row) => row.some((field) => /<[^>]*>/s.test(field)));
  const width = raw[0].length;
  meta.rows = raw.map((row) => {
    const values = row.map((field) => previewField(field, meta.defaults.html));
    while (values.length < width) values.push("");
    return values;
  });
  if (!meta.labels.length) meta.labels = Array<string>(width).fill("");
  mapFields(meta);
  return meta;
}
