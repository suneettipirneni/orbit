import { createHash } from "node:crypto";
import { constants, createWriteStream, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import { containsReplicaData } from "@orbit/anki.js";
import { DatabaseSync } from "node:sqlite";
import { PassThrough, Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createZstdDecompress } from "node:zlib";
import { ZipReader, type FileEntry } from "@zip.js/zip.js";
import type { PackageFileIdentity } from "../../types.ts";
import { ArchiveReader, extractDatabase } from "./archive.ts";
import { collectionCounts } from "./database.ts";
import { decodeManifest } from "./media-manifest.ts";

export interface UnpackCollectionPackageOptions {
  /** Filesystem path to the Anki package. */
  packagePath: string;
  /** New staging directory. It must not already exist. */
  outputDirectory: string;
  /** File identity to verify before reading the package. */
  expectedFile?: PackageFileIdentity;
  /** Maximum permitted database size in bytes. */
  maxDatabaseBytes?: number;
  /** Maximum permitted media size in bytes. */
  maxMediaBytes?: number;
  /** Mark a whole-profile replacement for a full sync before its first use. */
  markSchemaModified?: boolean;
}

function verify(stat: BigIntStats, expected: BigIntStats | PackageFileIdentity) {
  const fields = ["dev", "ino", "size", "mtimeNs"] as const;
  const changed =
    fields.some((k) => String(stat[k]) !== String(expected[k])) ||
    ("ctimeNs" in expected
      ? String(stat.ctimeNs) !== String(expected.ctimeNs)
      : String(stat.birthtimeNs) !== expected.birthtimeNs);
  if (changed) throw Error("The selected package changed. Select it again.");
}

async function inflate(entry: FileEntry, modern: boolean, max: number, sink: Writable) {
  const input = new PassThrough();
  const digest = createHash("sha1");
  let bytes = 0;
  const meter = new Transform({
    transform(chunk, _, done) {
      bytes += chunk.length;
      if (bytes > max) {
        done(Error("The media payload exceeds its size limit."));
        return;
      }
      digest.update(chunk);
      done(null, chunk);
    },
  });
  const write = modern
    ? pipeline(input, createZstdDecompress(), meter, sink)
    : pipeline(input, meter, sink);
  const read = entry.getData(Writable.toWeb(input)).catch((error) => {
    input.destroy(error);
    throw error;
  });
  const results = await Promise.allSettled([write, read]);
  for (const result of results) if (result.status === "rejected") throw result.reason;
  return { size: bytes, sha1: digest.digest() };
}

function checkDatabase(path: string, markSchemaModified: boolean) {
  const counts = collectionCounts(path);
  const db = new DatabaseSync(path, { readOnly: !markSchemaModified, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    // An old or externally produced backup can contain another device's
    // pending edits. Installing it as a local collection would clone the
    // device identity. Only the exporting owner can safely strip that data.
    if (containsReplicaData(db))
      throw Error(
        "This backup contains Orbit Sync data. Export a portable copy from the original device.",
      );
    if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' LIMIT 1").get())
      throw Error("The collection contains an unsupported SQLite trigger.");
    // These data tables use only built-in collations. Schema 15+ metadata indexes
    // use Anki's custom unicase collation, unavailable to Node's stock SQLite.
    for (const table of ["col", "cards", "notes", "revlog", "graves"]) {
      const check = db.prepare(`PRAGMA quick_check(${table})`).all();
      if (check.length !== 1 || check[0].quick_check !== "ok")
        throw Error("The collection database failed its integrity check.");
    }
    if (markSchemaModified) {
      const now = Date.now();
      db.prepare("UPDATE col SET scm=max(scm+1,ls+1,?), mod=max(mod+1,?)").run(now, now);
    }
  } finally {
    db.close();
  }
  return counts;
}

/** Read an original Anki package into fresh staging. No active profile files are replaced. */
export async function unpackCollectionPackage(options: UnpackCollectionPackageOptions) {
  const dbLimit = options.maxDatabaseBytes ?? 4 * 1024 ** 3;
  const mediaLimit = options.maxMediaBytes ?? 32 * 1024 ** 3;
  if (
    !Number.isSafeInteger(dbLimit) ||
    dbLimit < 1 ||
    !Number.isSafeInteger(mediaLimit) ||
    mediaLimit < 0
  )
    throw Error("Choose valid collection extraction limits.");
  const file = await open(options.packagePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile() || before.size > BigInt(Number.MAX_SAFE_INTEGER))
      throw Error("Choose a collection package file.");
    if (options.expectedFile) verify(before, options.expectedFile);
    const out = options.outputDirectory;
    await mkdir(out, { mode: 0o700 });
    try {
      const databasePath = join(out, "collection.anki2");
      const mediaDirectory = join(out, "collection.media");
      const size = Number(before.size);
      const { version } = await extractDatabase(file, size, databasePath, dbLimit);
      const counts = checkDatabase(databasePath, options.markSchemaModified ?? false);
      await mkdir(mediaDirectory, { mode: 0o700 });
      const reader = new ZipReader(new ArchiveReader(file, size), {
        useWebWorkers: false,
        checkSignature: true,
      });
      try {
        const numbered = new Map<string, FileEntry>();
        let manifest: FileEntry | undefined;
        for await (const entry of reader.getEntriesGenerator()) {
          if (entry.directory) continue;
          if (entry.filename === "media") {
            if (manifest) throw Error("Duplicate media manifests.");
            manifest = entry;
          } else if (/^\d+$/.test(entry.filename)) {
            if (numbered.has(entry.filename)) throw Error("Duplicate numbered media entries.");
            numbered.set(entry.filename, entry);
          }
        }
        const modern = version === 3;
        const chunks: Buffer[] = [];
        if (manifest)
          await inflate(
            manifest,
            modern,
            64 * 1024 ** 2,
            new Writable({
              write(chunk, _, done) {
                chunks.push(chunk);
                done();
              },
            }),
          );
        else if (modern || numbered.size) throw Error("Missing media manifest.");
        const media = decodeManifest(manifest ? Buffer.concat(chunks) : Buffer.from("{}"), modern);
        if (media.length !== numbered.size)
          throw Error("The media manifest does not match the archive.");
        let mediaBytes = 0;
        for (const record of media) {
          const member = numbered.get(record.index);
          if (!member) throw Error("A media file is missing from the archive.");
          numbered.delete(record.index);
          const limit = Math.min(mediaLimit - mediaBytes, record.size ?? Number.MAX_SAFE_INTEGER);
          const path = join(mediaDirectory, record.name);
          const checked = await inflate(
            member,
            modern,
            limit,
            createWriteStream(path, { flags: "wx", mode: 0o600 }),
          );
          if (record.sha1 && (!checked.sha1.equals(record.sha1) || checked.size !== record.size))
            throw Error("A media file failed its checksum or size check: " + record.name);
          mediaBytes += checked.size;
        }
        verify(await file.stat({ bigint: true }), before);
        verify(await lstat(options.packagePath, { bigint: true }), before);
        return { databasePath, mediaDirectory, counts, version, mediaFiles: media.length };
      } finally {
        await reader.close();
      }
    } catch (error) {
      await rm(out, { recursive: true, force: true });
      throw error;
    }
  } finally {
    await file.close();
  }
}
