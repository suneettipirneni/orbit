import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { checkName } from "./format.ts";

export async function* mediaNames(source: string) {
  const stats = await lstat(source).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
    return undefined;
  });
  if (!stats) return;
  if (!stats.isDirectory()) throw Error("Expected a local media directory.");
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name === ".DS_Store" || entry.name === ".trash") continue;
    checkName(entry.name);
    if (!entry.isFile()) throw Error("Remove media symlinks or subfolders before pairing.");
    yield entry.name;
  }
}

export async function stageMedia(source: string, destination: string) {
  await mkdir(destination, { mode: 0o700 });
  let count = 0;
  for await (const name of mediaNames(source)) {
    const original = join(source, name);
    const before = await lstat(original);
    if (!before.isFile()) throw Error("Media changed during enrollment.");
    await copyFile(original, join(destination, name), constants.COPYFILE_EXCL);
    const after = await lstat(original);
    if (before.ino !== after.ino || before.ctimeMs !== after.ctimeMs)
      throw Error("Media changed during enrollment. Close the collection and try again.");
    count++;
  }
  return count;
}
