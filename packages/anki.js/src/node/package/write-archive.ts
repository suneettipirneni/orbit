import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { lstat, open, readdir, realpath, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { PassThrough, Readable, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createZstdCompress, zstdCompressSync } from "node:zlib";
import { Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { stylesheetReferences } from "../media-references.ts";
import { collectionCounts } from "./database.ts";
import { encodeManifest, normalizedMediaName, type MediaRecord } from "./media-manifest.ts";

export interface ArchiveOptions {
  /** Omit for a collection-only backup. */
  mediaDirectory?: string;
  /** Must be a new filename. The caller owns replacement of an existing destination. */
  outputPath: string;
  /** Write a schema 11 collection and legacy media compatible with earlier Anki clients. */
  legacy?: boolean;
}

// Node and DOM expose the same WHATWG stream with different declaration versions.
function zipStream(stream: Readable): ReadableStream<Uint8Array> {
  return Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>;
}

async function* packageMediaFiles(directory: string, references?: ReadonlySet<string>) {
  if (!references) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isFile()) yield entry.name;
    }
    return;
  }
  // Use the filesystem's case rules, and retain the spelling used on the card.
  for (const name of references) {
    const info = await lstat(join(directory, name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT" && error.code !== "ENAMETOOLONG") throw error;
    });
    if (info?.isFile()) yield name;
  }
}

/** Stream a finished, private database into its final archive. */
export async function writePackageArchive(
  database: string,
  options: ArchiveOptions,
  mediaNames?: ReadonlySet<string>,
) {
  const modern = !options.legacy;
  const output = resolve(options.outputPath);
  const counts = collectionCounts(database);
  const mediaDirectory = options.mediaDirectory && (await realpath(options.mediaDirectory));
  if (mediaDirectory && (await realpath(dirname(output))) === mediaDirectory)
    throw Error("Choose an output outside the media directory.");
  // Set iteration visits names appended while exporting. A shared font
  // gets one ZIP member and a circular import cannot grow the work list.
  // Full collection backups already enumerate the entire media directory.
  const references = mediaNames && new Set(mediaNames);
  const files = mediaDirectory ? packageMediaFiles(mediaDirectory, references) : [];
  let cssBudget = 16 * 1024 * 1024;
  const members: MediaRecord[] = [];
  const names = new Set<string>();
  const dest = await open(output, "wx", 0o600);
  const identity = await dest.stat({ bigint: true });
  const stream = dest.createWriteStream();
  const zip = new ZipWriter(Writable.toWeb(stream), { useWebWorkers: false, level: 0 });
  try {
    await zip.add("meta", new Uint8ArrayReader(Uint8Array.of(8, modern ? 3 : 2)));
    const dbInput = createReadStream(database);
    if (modern) {
      const compressor = createZstdCompress();
      await Promise.all([
        pipeline(dbInput, compressor),
        zip.add("collection.anki21b", zipStream(compressor)),
      ]);
    } else {
      await zip.add("collection.anki21", zipStream(dbInput), { level: 6 });
    }
    const dummy = createGunzip();
    await Promise.all([
      pipeline(createReadStream(new URL("./upgrade-notice.anki2.gz", import.meta.url)), dummy),
      zip.add("collection.anki2", zipStream(dummy)),
    ]);
    for await (const filename of files) {
      const name = normalizedMediaName(filename);
      if (names.has(name)) throw Error("Two media files normalize to the same name: " + name);
      names.add(name);
      const path = join(mediaDirectory!, filename);
      const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      try {
        const before = await file.stat({ bigint: true });
        if (!before.isFile() || before.size > 0xffffffffn)
          throw Error("Unsupported media file: " + name);
        // Inspect exactly what we send to the ZIP writer. Opening CSS a
        // second time could discover dependencies from a different edit.
        const css: Buffer[] | undefined = references && /^_.*\.css$/i.test(name) ? [] : undefined;
        if (css && before.size > BigInt(cssBudget)) throw Error("Deck stylesheets exceed 16 MiB");
        const hash = createHash("sha1");
        const tap = new Transform({
          transform(chunk, _, done) {
            if (css) {
              cssBudget -= chunk.length;
              if (cssBudget < 0) return done(Error("Deck stylesheets exceed 16 MiB"));
              css.push(chunk);
            }
            hash.update(chunk);
            done(null, chunk);
          },
        });
        const encoder = modern ? createZstdCompress() : new PassThrough();
        const index = String(members.length);
        const read = file.createReadStream({ autoClose: false });
        try {
          await Promise.all([pipeline(read, tap, encoder), zip.add(index, zipStream(encoder))]);
        } finally {
          read.destroy();
          encoder.destroy();
        }
        const after = await lstat(path, { bigint: true });
        if (
          after.dev !== before.dev ||
          after.ino !== before.ino ||
          after.ctimeNs !== before.ctimeNs ||
          after.size !== before.size
        )
          throw Error("A media file changed during export: " + basename(path));
        if (css && references) {
          for (const child of stylesheetReferences(Buffer.concat(css).toString("utf8"))) {
            // Anki media is flat. Reject paths before even probing the
            // filesystem, including Windows separators on a Unix host.
            if (!/[\\/:\0]/.test(child)) references.add(child.normalize("NFC"));
          }
        }
        members.push({ index, name, size: Number(before.size), sha1: hash.digest() });
      } finally {
        await file.close();
      }
    }
    const manifest = encodeManifest(members, modern);
    await zip.add("media", new Uint8ArrayReader(modern ? zstdCompressSync(manifest) : manifest));
    await zip.close();
    return { version: modern ? 3 : 2, counts, mediaFiles: members.length };
  } catch (error) {
    stream.destroy();
    await dest.close();
    const current = await lstat(output, { bigint: true }).catch(() => undefined);
    if (current && current.dev === identity.dev && current.ino === identity.ino) await rm(output);
    throw error;
  } finally {
    await dest.close();
  }
}
