// Sizing is expressed in hex characters throughout the host interface.
// Two hex characters represent one byte. Three bytes fit four Base64
// characters, so the wire limit is 4 * ceil(hexLimit / 6). Check again
// after decoding since a final partial block rounds up to four characters.
// Keep conversion at the edge so retries and echo comparisons always
// refer to exactly the bytes sealed by the collection owner.

import type { Packet, LogEntry } from "./relay-types.ts";

// Detect host capabilities without importing Node or requiring its globals
// in a browser or React Native bundle. Both codecs must round-trip Base64.
interface Binary {
  toHex(): string;
  toBase64(): string;
}
interface TypedCodec {
  fromHex(value: string): Binary;
  fromBase64(value: string): Binary;
  prototype: Binary;
}
interface BufferCodec {
  from(value: string, encoding: "hex" | "base64"): { toString(format: "base64" | "hex"): string };
}
const arrays = Uint8Array as typeof Uint8Array & Partial<TypedCodec>;
const typed =
  typeof arrays.fromHex === "function" &&
  typeof arrays.fromBase64 === "function" &&
  typeof arrays.prototype.toHex === "function" &&
  typeof arrays.prototype.toBase64 === "function"
    ? (arrays as TypedCodec)
    : undefined;
const buffer = (globalThis as { Buffer?: BufferCodec }).Buffer;
export const supportsBase64 = !!typed || typeof buffer?.from === "function";

// The persistent queue and native bridge always use lowercase hex. Convert
// only the HTTP copy. Hosts without a native codec keep using hex.
export function pack({ id, body }: Packet): Packet {
  // Buffer.from(hex) silently drops a malformed suffix.
  if (typeof body !== "string" || body.length % 2 || !/^[a-f0-9]+$/.test(body))
    throw Error("Invalid sync packet.");
  const encoded = typed
    ? typed.fromHex(body).toBase64()
    : buffer?.from(body, "hex").toString("base64");
  if (!encoded) throw Error("Missing sync packet encoder.");
  return { id, body: encoded };
}

export function unpack(body: unknown, limit = 8 * 1024 * 1024): string {
  if (!supportsBase64 || typeof body !== "string" || body.length > 4 * Math.ceil(limit / 6))
    throw Error("Invalid encoded sync body.");
  // Both native decoders accept non-canonical input. Reject whitespace,
  // alternate alphabets, missing padding and non-zero trailing bits.
  let hex: string;
  if (typed) {
    const bytes = typed.fromBase64(body);
    if (bytes.toBase64() !== body) throw Error("Invalid encoded sync body.");
    hex = bytes.toHex();
  } else {
    const bytes = buffer?.from(body, "base64");
    if (!bytes || bytes.toString("base64") !== body) throw Error("Invalid encoded sync body.");
    hex = bytes.toString("hex");
  }
  if (hex.length > limit) throw Error("Invalid encoded sync body.");
  return hex;
}

// A corrupt speculative media read must never hold up ordered replay.
export function unpackPreview(rows: unknown, encoded = true): LogEntry[] | undefined {
  if (!Array.isArray(rows) || !rows.length || rows.length > 8) return;
  const result: LogEntry[] = [];
  try {
    for (const row of rows) {
      const { id, cursor, body } = row;
      if (
        typeof id !== "string" ||
        !/^[a-f0-9]{24}$/.test(id) ||
        !Number.isSafeInteger(cursor) ||
        cursor <= 0 ||
        typeof body !== "string"
      )
        return;
      const hex = encoded ? unpack(body, 256 * 1024) : body;
      if (hex.length > 256 * 1024 || hex.length % 2 || !/^[0-9a-f]+$/.test(hex)) return;
      result.push({ id, cursor, body: hex });
    }
    return result;
  } catch {
    return;
  }
}
