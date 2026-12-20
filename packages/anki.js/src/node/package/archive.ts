import { Reader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { PassThrough, Writable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { createZstdDecompress } from "node:zlib";
import { packageVersion } from "./metadata.ts";

export class ArchiveReader extends Reader<FileHandle> {
  readonly file: FileHandle;
  constructor(file: FileHandle, size: number) {
    super(file);
    this.file = file;
    this.size = size;
  }
  async readUint8Array(offset: number, length: number) {
    const buffer = Buffer.alloc(Math.min(length, Math.max(0, this.size - offset)));
    let pos = 0;
    while (pos < buffer.length) {
      const { bytesRead } = await this.file.read(buffer, pos, buffer.length - pos, offset + pos);
      if (!bytesRead) throw Error("The Anki package ended unexpectedly.");
      pos += bytesRead;
    }
    return buffer;
  }
}

const databases = ["collection.anki2", "collection.anki21", "collection.anki21b"];

export async function extractDatabase(
  file: FileHandle,
  size: number,
  output: string,
  maxBytes: number,
) {
  const reader = new ZipReader(new ArchiveReader(file, size), {
    useWebWorkers: false,
    checkSignature: true,
  });
  try {
    const members = new Map<string, FileEntry>();
    let mediaFiles = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      if (entry.directory) continue;
      if (/^\d+$/.test(entry.filename)) mediaFiles++;
      if (entry.filename !== "meta" && !databases.includes(entry.filename)) continue;
      if (members.has(entry.filename))
        throw Error("The package contains duplicate collection entries.");
      members.set(entry.filename, entry);
    }
    const meta = members.get("meta");
    let version = members.has("collection.anki21") ? 2 : 1;
    if (meta) {
      if (meta.uncompressedSize > 65536) throw Error("Invalid Anki package metadata.");
      const bytes = new Uint8Array(meta.uncompressedSize);
      let offset = 0;
      await meta.getData(
        new WritableStream<Uint8Array>({
          write(chunk) {
            if (offset + chunk.length > bytes.length) throw Error("Invalid Anki package metadata.");
            bytes.set(chunk, offset);
            offset += chunk.length;
          },
        }),
      );
      version = packageVersion(bytes.subarray(0, offset));
    }
    const database = members.get(databases[version - 1]);
    if (!database) throw Error("The package is missing its collection database.");
    const input = new PassThrough();
    let written = 0;
    const limit = new Transform({
      transform(chunk, _, done) {
        written += chunk.length;
        if (written > maxBytes) done(Error("The collection exceeds the inspection size limit."));
        else done(null, chunk);
      },
    });
    const outputStream = createWriteStream(output, { flags: "wx", mode: 0o600 });
    const write =
      version === 3
        ? pipeline(input, createZstdDecompress(), limit, outputStream)
        : pipeline(input, limit, outputStream);
    const extract = database.getData(Writable.toWeb(input)).catch((error) => {
      input.destroy(error);
      throw error;
    });
    const results = await Promise.allSettled([write, extract]);
    for (const result of results) if (result.status === "rejected") throw result.reason;
    return { mediaFiles, version };
  } finally {
    await reader.close();
  }
}
