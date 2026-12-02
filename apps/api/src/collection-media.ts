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
