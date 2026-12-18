import { openRegularFile } from "@orbit/collection";
import { lstat } from "node:fs/promises";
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
  const { file, stat } = await openRegularFile(path);
  try {
    if ((await call("noteMediaContext", {})).collectionId !== context.collectionId)
      throw Error("Attachment unavailable in the current collection.");
    return { file, stat, context };
  } catch (error) {
    await file.close();
    throw error;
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
