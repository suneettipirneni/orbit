import type { FileHandle } from "node:fs/promises";
import { readBytes } from "./read-bytes.ts";

const pcmSubtype = Buffer.from("0100000000001000800000aa00389b71", "hex");

function pcmFormat(bytes: Buffer) {
  if (bytes.length < 16) return;
  const encoding = bytes.readUInt16LE(0);
  const extensible =
    encoding === 0xfffe &&
    bytes.length >= 40 &&
    bytes.readUInt16LE(16) >= 22 &&
    bytes.subarray(24, 40).equals(pcmSubtype);
  if (encoding !== 1 && !extensible) return;
  const channels = bytes.readUInt16LE(2);
  const rate = bytes.readUInt32LE(4);
  const width = Math.ceil(bytes.readUInt16LE(14) / 8);
  if (!rate || channels < 1 || channels > 32 || width < 1 || width > 4) return;
  return { rate, width, stride: width * channels };
}

export async function waveform(file: FileHandle, size: number) {
  if (size < 12) return {};
  const header = await readBytes(file, 0, 12);
  if (header.toString("latin1", 0, 4) !== "RIFF" || header.toString("latin1", 8) !== "WAVE")
    return {};
  const end = Math.min(size, header.readUInt32LE(4) + 8);
  let format: ReturnType<typeof pcmFormat>;
  let position = 12;
  // Skip metadata by offset, including the padding byte on odd-sized chunks.
  while (position + 8 <= end) {
    const chunk = await readBytes(file, position, 8);
    const id = chunk.toString("latin1", 0, 4);
    const length = chunk.readUInt32LE(4);
    position += 8;
    if (position + length > end) return {};
    if (id === "fmt ") {
      format = pcmFormat(await readBytes(file, position, Math.min(length, 40)));
      if (!format) return {};
    }
    if (id === "data") {
      if (!format) return {};
      const frames = Math.floor(length / format.stride);
      if (!frames) return {};
      const bins = Math.min(frames, 64);
      const peaks: number[] = [];
      for (let index = 0; index < bins; index++) {
        const start = Math.floor((index * frames) / bins);
        const span = Math.floor(((index + 1) * frames) / bins) - start;
        const count = Math.min(128, span);
        const first = start + Math.floor((span - count) / 2);
        const samples = await readBytes(
          file,
          position + first * format.stride,
          count * format.stride,
        );
        let peak = 0;
        for (let i = 0; i < samples.length; i += format.width) {
          const sample = format.width === 1 ? samples[i] - 128 : samples.readIntLE(i, format.width);
          peak = Math.max(peak, Math.abs(sample));
        }
        peaks.push(peak);
      }
      const max = Math.max(1, ...peaks);
      return {
        waveform: peaks.map((peak) => Math.round((100 * peak) / max)),
        seconds: frames / format.rate,
      };
    }
    position += length + (length % 2);
  }
  return {};
}
