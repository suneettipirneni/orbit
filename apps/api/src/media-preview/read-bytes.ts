import type { FileHandle } from "node:fs/promises";

// Use positional reads so header checks and waveform sampling can share a descriptor.
export async function readBytes(file: FileHandle, position: number, length: number) {
  const bytes = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await file.read(bytes, offset, length - offset, position + offset);
    if (!bytesRead) throw new Error("Attachment changed while loading.");
    offset += bytesRead;
  }
  return bytes;
}
