import { createReadStream } from "node:fs";

export const delimiters = ["\t", "|", ";", ":", ",", " "] as const;
export const delimiterNames = ["tab", "pipe", "semicolon", "colon", "comma", "space"] as const;

async function* utf8Chunks(path: string, preserveBom = false): AsyncGenerator<string> {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: preserveBom });
  for await (const bytes of createReadStream(path)) {
    const text = decoder.decode(bytes, { stream: true });
    if (text) yield text;
  }
  const last = decoder.decode();
  if (last) yield last;
}

// Anki chooses the first supported separator present in the first 8192 bytes
// after the leading metadata lines, even if it occurs inside a quoted field.
export async function readHeader(path: string, onHeader: (line: string, first: boolean) => void) {
  const sample = Buffer.alloc(8192);
  let length = 0;
  let header = true;
  let first = true;
  let pending = "";
  let newlineOffset = 0;
  function sampleText(text: string) {
    if (length < sample.length)
      length += Buffer.from(text.slice(0, sample.length - length)).copy(sample, length);
  }
  function consume(last: boolean) {
    while (pending) {
      const head = first && pending.startsWith("\ufeff") ? pending.slice(1) : pending;
      if (!head.startsWith("#") && !(first && head.startsWith("tags:"))) {
        if (!last && first && "tags:".startsWith(head)) return;
        header = false;
        sampleText(pending);
        pending = "";
        return;
      }
      const end = pending.indexOf("\n", newlineOffset);
      if (end < 0 && !last) {
        newlineOffset = pending.length;
        return;
      }
      newlineOffset = 0;
      const line = end < 0 ? pending : pending.slice(0, end).replace(/\r$/, "");
      onHeader(first ? line.replace(/^\ufeff/, "") : line, first);
      pending = end < 0 ? "" : pending.slice(end + 1);
      first = false;
    }
  }
  // get_csv_metadata validates the complete file as UTF-8 before previewing.
  for await (const chunk of utf8Chunks(path, true)) {
    if (!header) {
      sampleText(chunk);
      continue;
    }
    pending += chunk;
    consume(false);
  }
  if (header) consume(true);
  const index = delimiters.findIndex((char) =>
    sample.subarray(0, length).includes(char.charCodeAt(0)),
  );
  return index < 0 ? 5 : index;
}

class CsvReader {
  private row: string[] = [];
  private field = "";
  private state: "start" | "plain" | "quoted" | "afterQuote" | "comment" = "start";

  *push(text: string, separator: string, comments: boolean) {
    for (const char of text) {
      if (this.state === "comment") {
        if (char === "\n") this.state = "start";
        continue;
      }
      if (this.state === "quoted") {
        if (char === '"') this.state = "afterQuote";
        else this.field += char;
        continue;
      }
      if (char === '"') {
        if (this.state === "start") {
          this.state = "quoted";
          continue;
        }
        if (this.state === "afterQuote") {
          this.state = "quoted";
          this.field += char;
          continue;
        }
      }
      if (char === separator) {
        this.row.push(this.field);
        this.field = "";
        this.state = "start";
      } else if (char === "\n" || char === "\r") {
        if (this.row.length || this.state !== "start") yield this.finishRow();
      } else if (comments && char === "#" && this.state === "start" && !this.row.length) {
        this.state = "comment";
      } else {
        this.field += char;
        this.state = "plain";
      }
    }
  }

  private finishRow() {
    this.row.push(this.field);
    const row = this.row;
    this.field = "";
    this.row = [];
    this.state = "start";
    return row;
  }

  *finish() {
    // rust-csv emits an empty record for a final comment without a newline.
    if (this.row.length || this.state !== "start") yield this.finishRow();
  }
}

export function parseColumnLabels(value: string, delimiter: number): string[] {
  const reader = new CsvReader();
  for (const row of reader.push(value, delimiters[delimiter], false)) return row;
  return reader.finish().next().value ?? [];
}

/** Raw rows, including embedded newlines; escaping and note mapping happen at commit. */
export async function* iterateTextRows(path: string, delimiter: number): AsyncGenerator<string[]> {
  const separator = delimiters[delimiter];
  if (!separator) throw Error("Choose a supported text separator.");
  const reader = new CsvReader();
  let first = true;
  let legacyTags = false;
  let afterLegacyTags = false;
  let prefix = "";
  for await (let chunk of utf8Chunks(path)) {
    if (first) {
      prefix += chunk;
      if (prefix.length < 5 && "tags:".startsWith(prefix)) continue;
      chunk = prefix;
      prefix = "";
      first = false;
      legacyTags = chunk.startsWith("tags:");
    }
    if (legacyTags) {
      const end = chunk.indexOf("\n");
      if (end < 0) continue;
      chunk = chunk.slice(end + 1);
      legacyTags = false;
      afterLegacyTags = true;
    }
    if (afterLegacyTags && chunk.length) {
      // The CSV parser begins at a new stream after the legacy tags line.
      chunk = chunk.replace(/^\ufeff/, "");
      afterLegacyTags = false;
    }
    yield* reader.push(chunk, separator, true);
  }
  if (prefix) yield* reader.push(prefix, separator, true);
  yield* reader.finish();
}
