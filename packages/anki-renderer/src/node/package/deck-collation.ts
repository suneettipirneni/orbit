import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// Full case-fold table used by unicase 2.6.0 in Anki's pinned Cargo.lock.
// Each line contains one Unicode scalar followed by its folded sequence.
let mapping: Map<string, string> | undefined;
export function deckFold(text: string) {
  if (!mapping) {
    const table = gunzipSync(
      readFileSync(new URL("./unicase-fold.txt.gz", import.meta.url)),
    ).toString("utf8");
    mapping = new Map(
      table
        .trimEnd()
        .split("\n")
        .map((line) => {
          const char = String.fromCodePoint(line.codePointAt(0)!);
          return [char, line.slice(char.length)];
        }),
    );
  }
  let out = "";
  for (const char of text) out += mapping.get(char) ?? char;
  return out;
}

export function normalizeAnkiDeckName(value: string) {
  return value
    .split("::")
    .map(
      (component) =>
        component
          .normalize("NFC")
          // Deck name components exclude ASCII control characters.
          // oxlint-disable-next-line no-control-regex
          .replace(/[\u0000-\u001f\u007f]/gu, "")
          .replace(/^[:\p{White_Space}]+|[:\p{White_Space}]+$/gu, "") || "blank",
    )
    .join("::");
}
