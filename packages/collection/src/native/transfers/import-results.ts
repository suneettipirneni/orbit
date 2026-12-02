import type { CoreCollection } from "@orbit/anki-core";
import { validDeckPackageOptions, type DeckPackageOptions } from "@orbit/contracts";

// ImportResponse.log is already the protobuf consumed by the paged results reader.
// Keep the native response as bytes so a large import does not expand into JS strings.
function fieldBytes(tag: number, value: Buffer) {
  const header = [tag * 8 + 2];
  let length = value.length;
  while (length >= 128) {
    header.push((length % 128) | 128);
    length = Math.floor(length / 128);
  }
  header.push(length);
  return Buffer.concat([Buffer.from(header), value]);
}

function uint(data: Buffer, start: number) {
  let pos = start;
  let value = 0;
  let factor = 1;
  while (pos < data.length && factor <= 2 ** 49) {
    const byte = data[pos++];
    value += (byte & 127) * factor;
    if (!(byte & 128) && Number.isSafeInteger(value)) return { value, pos };
    factor *= 128;
  }
  throw Error("Invalid Anki import response.");
}

function scan(
  data: Buffer,
  visit: (field: number, wire: number, start: number, end: number, n: number) => void,
) {
  let pos = 0;
  while (pos < data.length) {
    const key = uint(data, pos);
    const field = Math.floor(key.value / 8),
      wire = key.value % 8;
    if (!field || (wire !== 0 && wire !== 2)) throw Error("Unexpected Anki import result field.");
    const next = uint(data, key.pos);
    const end = wire === 2 ? next.pos + next.value : next.pos;
    if (end > data.length) throw Error("Truncated Anki import response.");
    visit(field, wire, next.pos, end, next.value);
    pos = end;
  }
}

export function importFile(core: CoreCollection, path: string, options?: DeckPackageOptions) {
  const filename = fieldBytes(1, Buffer.from(path));
  let raw: Buffer;
  if (options) {
    if (!validDeckPackageOptions(options)) throw Error("Invalid deck import options.");
    // ImportAnkiPackageOptions consists of five one-byte booleans/enum values.
    const fields = Buffer.from([
      8,
      Number(options.merge_notetypes),
      16,
      options.update_notes,
      24,
      options.update_notetypes,
      32,
      Number(options.with_scheduling),
      40,
      Number(options.with_deck_configs),
    ]);
    raw = core.invokeRaw("ImportAnkiPackage", Buffer.concat([filename, fieldBytes(2, fields)]));
  } else {
    raw = core.invokeRaw("ImportJsonFile", filename);
  }
  let log: Buffer | undefined;
  scan(raw, (tag, wire, start, end) => {
    if (tag === 2 && wire === 2) log = raw.subarray(start, end);
  });
  if (!log) throw Error("Import completed without an Anki result log.");
  let found = 0;
  scan(log, (tag, wire, _start, _end, n) => {
    if (tag === 10 && wire === 0) found = n;
  });
  return { log, found };
}
