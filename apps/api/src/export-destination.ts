import { link, lstat, open, realpath, rename, unlink } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

function inside(root: string, target: string) {
  const path = relative(root, target);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

async function identity(path: string) {
  try {
    const info = await lstat(path, { bigint: true });
    if (!info.isFile()) throw new Error("Choose a regular file for the export.");
    return [info.dev, info.ino, info.ctimeNs, info.size].join("/");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function exportDestination(selected: string, extension: string, profiles: string) {
  const folder = await realpath(dirname(selected));
  if (inside(await realpath(profiles), folder))
    throw new Error("Save the export outside the profile directory.");
  const normalized = !selected.toLowerCase().endsWith("." + extension);
  const name = basename(selected) + (normalized ? "." + extension : "");
  if (extension === "apkg" && /^(?:collection|backup-.*)\.apkg$/i.test(name))
    throw new Error(
      "Anki reserves this filename for collection backups. Choose another name for the deck package.",
    );
  const path = join(folder, name);
  const before = await identity(path);
  return {
    name,
    folder,
    confirm: normalized && before !== null,
    async publish(staged: string) {
      if ((await identity(path)) !== before)
        throw new Error("The destination file changed. Choose the destination again.");
      if (before !== null) return rename(staged, path);
      try {
        await link(staged, path);
      } catch (error) {
        if (!["EPERM", "ENOSYS", "ENOTSUP"].includes((error as NodeJS.ErrnoException).code ?? ""))
          throw error;
        // Drives without hard links can still publish the staged file with rename.
        const reservation = await open(path, "wx", 0o600);
        await reservation.close();
        const reserved = await identity(path);
        try {
          await rename(staged, path);
        } catch (reason) {
          if ((await identity(path)) === reserved) await unlink(path);
          throw reason;
        }
      }
    },
  };
}
