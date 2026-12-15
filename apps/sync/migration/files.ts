// A closed profile includes the study shelf, timeline, local preferences,
// media database and possibly a WAL with the latest committed grade.
// Preserve every regular file in the private backup. Only enroll.ts knows
// which subset can cross the boundary into a new encrypted enrollment.
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, lstat, mkdir, open, readdir } from "node:fs/promises";
import { join } from "node:path";

export async function fileDigest(path: string) {
  await using file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  const hash = createHash("sha256");
  for await (const chunk of file.createReadStream({ autoClose: false })) hash.update(chunk);
  return hash.digest("hex");
}

// Include empty directories and frame each filename independently. A pair
// of files named "a", "bc" must never compare equal to "ab", "c".
export async function tree(root: string, destination?: string) {
  const hash = createHash("sha256");
  async function walk(relative: string) {
    const folder = join(root, relative);
    if (!(await lstat(folder)).isDirectory()) throw Error("Expected a regular migration folder.");
    if (destination) await mkdir(join(destination, relative), { mode: 0o700 });
    for (const name of (await readdir(folder)).sort()) {
      const entry = join(relative, name);
      const path = join(root, entry);
      const info = await lstat(path, { bigint: true });
      if (info.isDirectory()) {
        hash.update(JSON.stringify([entry, "directory"]));
        await walk(entry);
      } else {
        if (!info.isFile()) throw Error("Remove links and special files before migration.");
        if (destination)
          await copyFile(
            path,
            join(destination, entry),
            constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE,
          );
        hash.update(JSON.stringify([entry, await fileDigest(path)]));
      }
      const after = await lstat(path, { bigint: true });
      if (info.ino !== after.ino || info.ctimeNs !== after.ctimeNs)
        throw Error("Profile changed during migration.");
    }
  }
  await walk("");
  return hash.digest("hex");
}
