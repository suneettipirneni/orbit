import type { FileHandle } from "node:fs/promises";

export async function readBytes(file: FileHandle, start: number, length: number) {
  const out = Buffer.allocUnsafe(length);
  for (let offset = 0; offset < length;) {
    const { bytesRead } = await file.read(out, offset, length - offset, start + offset);
    if (!bytesRead) throw Error("Truncated Anki import log.");
    offset += bytesRead;
  }
  return out;
}

// Only read headers while building the page index. A single note may contain
// large rich-text fields that are only needed when the corresponding page opens.
export function logCursor(file: FileHandle, size: number) {
  let base = 0,
    chunk: Buffer = Buffer.alloc(0);
  return async (position: number) => {
    if (position < base || (position + 20 > base + chunk.length && base + chunk.length < size)) {
      base = position;
      chunk = await readBytes(file, position, Math.min(size - position, 65536));
    }
    let offset = position - base;
    function uint() {
      let n = 0n;
      for (let shift = 0n; shift <= 63n && offset < chunk.length; shift += 7n) {
        const b = chunk[offset++];
        n |= BigInt(b & 127) << shift;
        if (!(b & 128)) return n;
      }
      throw Error("Invalid import log integer.");
    }
    const key = Number(uint());
    const tag = Math.floor(key / 8),
      wire = key % 8;
    if (!Number.isSafeInteger(key) || !tag) throw Error("Invalid import log field.");
    const value = wire === 0 ? uint() : 0n;
    const length =
      wire === 2 ? Number(uint()) : wire === 0 ? 0 : wire === 1 ? 8 : wire === 5 ? 4 : -1;
    const start = base + offset,
      next = start + length;
    if (length < 0 || !Number.isSafeInteger(next) || next > size)
      throw Error("Invalid import log length.");
    return { tag, wire, value, start, length, next };
  };
}
