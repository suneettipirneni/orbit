// The persistent queue and native bridge always use lowercase hex. Convert
// only the HTTP copy. Hosts without a native codec keep using protocol 2.
const typed =
  typeof Uint8Array.fromHex === "function" &&
  typeof Uint8Array.fromBase64 === "function" &&
  typeof Uint8Array.prototype.toHex === "function" &&
  typeof Uint8Array.prototype.toBase64 === "function";
const buffer = globalThis.Buffer;
export const supportsBase64 = typed || typeof buffer?.from === "function";

export function pack({ id, body }) {
  // Buffer.from(hex) silently drops a malformed suffix.
  if (typeof body !== "string" || body.length % 2 || !/^[a-f0-9]+$/.test(body))
    throw Error("Invalid sync packet.");
  const encoded = typed
    ? Uint8Array.fromHex(body).toBase64()
    : buffer.from(body, "hex").toString("base64");
  return { id, body: encoded };
}

export function unpack(body, limit = 8 * 1024 * 1024) {
  if (!supportsBase64 || typeof body !== "string" || body.length > 4 * Math.ceil(limit / 6))
    throw Error("Invalid encoded sync body.");
  // Both native decoders accept non-canonical input. Reject whitespace,
  // alternate alphabets, missing padding and non-zero trailing bits.
  const bytes = typed ? Uint8Array.fromBase64(body) : buffer.from(body, "base64");
  if (bytes.length * 2 > limit || (typed ? bytes.toBase64() : bytes.toString("base64")) !== body)
    throw Error("Invalid encoded sync body.");
  return typed ? bytes.toHex() : bytes.toString("hex");
}

// A corrupt speculative media read must never hold up ordered replay.
export function unpackPreview(rows) {
  if (!Array.isArray(rows) || rows.length > 8) return;
  try {
    return rows.map(({ id, cursor, body }) => ({ id, cursor, body: unpack(body, 256 * 1024) }));
  } catch {
    return;
  }
}
