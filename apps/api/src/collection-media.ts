import { constants } from "node:fs";
import { lstat, open, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import type { Call } from "@orbit/contracts";

export function checkMediaName(name: string) {
  if (!name || name === "." || name === ".." || /[/\\:\0]/.test(name))
    throw new Error("Invalid collection media filename.");
}

// Keep the same descriptor from the regular-file check through the last byte read.
export async function openAttachment(call: Call, name: string, profile?: string) {
  checkMediaName(name);
  const context = await call("noteMediaContext", {});
  if (profile !== undefined && context.profile !== profile)
    throw Error("Reopen media in the current profile.");
  const path = join(context.directory, name);
  let file: FileHandle | undefined;
  try {
    const before = await lstat(path, { bigint: true });
    if (!before.isFile()) throw Error();
    file = await open(
      path,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    const stat = await file.stat({ bigint: true });
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino) throw Error();
    if ((await call("noteMediaContext", {})).collectionId !== context.collectionId) throw Error();
    return { file, stat, context };
  } catch {
    await file?.close();
    throw new Error("Attachment unavailable in the current collection.");
  }
}

// The renderer needs a yes/no answer, not file contents or a directory
// listing. lstat checks the entry itself so a link never counts as a
// downloaded attachment. Actual playback still opens its own descriptor.
export async function reviewMediaReady(call: Call, names: unknown[]) {
  if (names.length > 64) throw Error("Too many media references.");
  const files = names.map((name) => {
    if (typeof name !== "string") throw Error("Invalid media reference.");
    checkMediaName(name);
    return name;
  });
  const { directory } = await call("noteMediaContext", {});
  const present = await Promise.all(
    files.map(async (name) => {
      try {
        const entry = await lstat(join(directory, name));
        return entry.isFile() && entry.size > 0;
      } catch {
        return false;
      }
    }),
  );
  return present.every(Boolean);
}
