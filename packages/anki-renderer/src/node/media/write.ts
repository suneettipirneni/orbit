import { createHash } from "node:crypto";
import { lstat, mkdtemp, open, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { hashedMediaFilename, normalizeMediaFilename } from "../media-filename.ts";
import { readMediaFile } from "./file-source.ts";
import { registerMedia } from "./sync-entry.ts";
import { requireFilename } from "./filename.ts";

interface MediaWriteOptions {
  /** Uploads with a size limit must also contain at least one byte. */
  limit?: number;
  /** Recheck the active profile immediately before publishing. */
  beforeCommit?: () => Promise<void> | void;
}

async function inspectName(directory: string, name: string, sha1: string) {
  const path = join(directory, name);
  const info = await lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info) return { name };
  if (!info.isFile()) throw Error("A collection entry with this name is not a regular file.");
  const hash = createHash("sha1");
  for await (const chunk of readMediaFile(path, false)) hash.update(chunk);
  return { name, info, matches: sha1 === hash.digest("hex") };
}

async function chooseName(directory: string, name: string, sha1: string) {
  const lower = normalizeMediaFilename(name.toLowerCase());
  let candidate = await inspectName(directory, name, sha1);
  if (!candidate.matches && lower !== name) candidate = await inspectName(directory, lower, sha1);
  if (candidate.info && !candidate.matches) {
    candidate = await inspectName(directory, hashedMediaFilename(lower, sha1), sha1);
    if (candidate.info && !candidate.matches)
      throw Error("An unrelated attachment already uses the checksum filename.");
  }
  return candidate;
}

export async function writeCollectionMedia(
  mediaDirectory: string,
  name: string,
  data: Uint8Array | Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  { limit, beforeCommit }: MediaWriteOptions = {},
): Promise<string> {
  requireFilename(name);
  const directory = resolve(mediaDirectory);
  const chunks = data instanceof Uint8Array ? [data] : data;
  const filename = normalizeMediaFilename(name);
  const folder = await mkdtemp(join(directory, ".orbit-add-"));
  const staged = join(folder, "attachment");
  try {
    const file = await open(staged, "wx", 0o600);
    const hash = createHash("sha1");
    try {
      let size = 0;
      for await (const chunk of chunks) {
        size += chunk.length;
        if (limit !== undefined && size > limit)
          throw Error("Choose a media file of " + limit / (1024 * 1024) + " MiB or smaller.");
        await file.writeFile(chunk);
        hash.update(chunk);
      }
      if (limit !== undefined && !size) throw Error("This media file is empty.");
    } finally {
      await file.close();
    }
    const sha1 = hash.digest("hex");
    for (let attempt = 0; attempt < 4; attempt++) {
      const target = await chooseName(directory, filename, sha1);
      await beforeCommit?.();
      if (registerMedia(directory, target.name, staged, sha1, target.info)) return target.name;
    }
    throw Error("The collection media changed. Try adding the file again.");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
