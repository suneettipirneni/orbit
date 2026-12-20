import { Buffer } from "node:buffer";
import { posix, win32 } from "node:path";
import { normalizeMediaFilename } from "../media-filename.ts";

export interface MediaRecord {
  /** Lookup key for the matching entry. */
  index: string;
  /** File name within the selected source. */
  name: string;
  /** File size in bytes. */
  size?: number;
  /** SHA-1 digest of the file contents. */
  sha1?: Buffer;
}

function varint(value: number) {
  const bytes = [];
  do {
    const byte = value % 128;
    value = Math.floor(value / 128);
    bytes.push(byte + (value ? 128 : 0));
  } while (value);
  return Buffer.from(bytes);
}

function bytesField(key: number, value: Buffer) {
  return Buffer.concat([Buffer.from([key]), varint(value.length), value]);
}

export function encodeManifest(entries: MediaRecord[], modern: boolean) {
  if (!modern)
    return Buffer.from(JSON.stringify(Object.fromEntries(entries.map((e) => [e.index, e.name]))));
  return Buffer.concat(
    entries.map((entry) =>
      bytesField(
        10,
        Buffer.concat([
          bytesField(10, Buffer.from(entry.name)),
          Buffer.from([16]),
          varint(entry.size!),
          bytesField(26, entry.sha1!),
        ]),
      ),
    ),
  );
}

function fields(buffer: Buffer, visit: (field: number, value: Buffer | bigint) => void) {
  let pos = 0;
  function integer() {
    let result = 0n;
    for (let shift = 0n; shift < 70n && pos < buffer.length; shift += 7n) {
      const b = buffer[pos++];
      result |= BigInt(b & 127) << shift;
      if (!(b & 128)) return result;
    }
    throw Error("Invalid media manifest integer.");
  }
  while (pos < buffer.length) {
    const key = Number(integer());
    const field = Math.floor(key / 8);
    if (!Number.isSafeInteger(key) || field < 1) throw Error("Invalid media manifest field.");
    switch (key % 8) {
      case 0:
        visit(field, integer());
        break;
      case 2: {
        const length = Number(integer());
        if (!Number.isSafeInteger(length) || pos + length > buffer.length)
          throw Error("Invalid media manifest length.");
        visit(field, buffer.subarray(pos, pos + length));
        pos += length;
        break;
      }
      case 1:
        pos += 8;
        break;
      case 5:
        pos += 4;
        break;
      default:
        throw Error("Invalid media manifest wire type.");
    }
    if (pos > buffer.length) throw Error("Truncated media manifest.");
  }
}

export function normalizedMediaName(name: string, legacy = false) {
  if (
    !name ||
    name === "." ||
    name === ".." ||
    posix.basename(name) !== name ||
    win32.basename(name) !== name
  )
    throw Error("The media manifest contains an invalid filename.");
  const normalized = normalizeMediaFilename(name);
  if (!legacy && normalized !== name.normalize("NFC"))
    throw Error("Choose an Anki-compatible media filename: " + name);
  return normalized;
}

export function decodeManifest(buffer: Buffer, modern: boolean) {
  const entries: MediaRecord[] = [];
  if (modern) {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    fields(buffer, (field, value) => {
      if (field !== 1) return;
      if (typeof value === "bigint") throw Error("Invalid media record.");
      let name = "",
        size = 0,
        sha1: Buffer | undefined;
      fields(value, (field, v) => {
        if (field === 1 && Buffer.isBuffer(v)) name = decoder.decode(v);
        else if (field === 2 && typeof v === "bigint") size = Number(v);
        else if (field === 3 && Buffer.isBuffer(v)) sha1 = v;
      });
      if (!sha1 || sha1.length !== 20 || !Number.isInteger(size) || size < 0 || size > 0xffffffff)
        throw Error("Invalid media checksum or size.");
      entries.push({ index: String(entries.length), name: normalizedMediaName(name), size, sha1 });
    });
  } else {
    const mapping: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer));
    if (!mapping || typeof mapping !== "object" || Array.isArray(mapping))
      throw Error("Invalid legacy media manifest.");
    for (const [index, name] of Object.entries(mapping)) {
      if (!/^(0|[1-9]\d*)$/.test(index) || typeof name !== "string")
        throw Error("Invalid legacy media record.");
      entries.push({ index, name: normalizedMediaName(name, true) });
    }
  }
  return entries;
}
