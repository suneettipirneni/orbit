import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { requireFilename } from "./filename.ts";

export async function readCollectionMedia(directory: string, name: string): Promise<Buffer> {
  requireFilename(name);
  const root = await realpath(directory);
  const path = await realpath(join(root, name));
  if (dirname(path) !== root) throw new Error("Media file is outside the collection.");
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    if (!(await file.stat()).isFile()) throw new Error("Choose a regular media file.");
    return await file.readFile();
  } finally {
    await file.close();
  }
}
