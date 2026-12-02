import { createHash } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { lstat, opendir } from "node:fs/promises";
import { extname, join } from "node:path";
import formats from "@orbit/collection/media-types.json" with { type: "json" };
import type { Call, MediaFile, MediaKind } from "@orbit/contracts";

const images = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".tif",
  ".tiff",
  ".avif",
  ".heic",
]);
const mimeTypes: Readonly<Record<string, string>> = formats;
const byName = new Intl.Collator("en", { sensitivity: "accent" });

export function mediaKind(name: string): MediaKind {
  const extension = extname(name).toLowerCase();
  if (extension === ".svg") return "SVG";
  if (images.has(extension)) return "Image";
  const mime = mimeTypes[extension];
  if (mime?.startsWith("audio/")) return "Audio";
  if (mime?.startsWith("video/")) return "Video";
  return "Other";
}

export function mediaVersion(collectionId: string, name: string, stat: BigIntStats) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        collectionId,
        name,
        ...[stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].map(String),
      ]),
    )
    .digest("hex");
}

export async function listMedia(call: Call, profile: string): Promise<MediaFile[]> {
  const context = await call("noteMediaContext", {});
  if (context.profile !== profile) throw new Error("Reopen media in the current profile.");
  const files: MediaFile[] = [];
  const directory = await opendir(context.directory);
  for await (const entry of directory) {
    if (entry.name.startsWith(".") || !entry.isFile()) continue;
    const stat = await lstat(join(context.directory, entry.name), { bigint: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
    if (!stat?.isFile()) continue;
    files.push({
      name: entry.name,
      kind: mediaKind(entry.name),
      size: Number(stat.size),
      modified: Number(stat.mtimeMs),
      version: mediaVersion(context.collectionId, entry.name, stat),
    });
  }
  const current = await call("noteMediaContext", {});
  if (current.profile !== profile || current.collectionId !== context.collectionId)
    throw new Error("The open collection changed.");
  return files.sort((a, b) => byName.compare(a.name, b.name) || (a.name < b.name ? -1 : 1));
}
