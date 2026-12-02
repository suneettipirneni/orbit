import { createHash } from "node:crypto";
import { lstat, opendir } from "node:fs/promises";
import { join } from "node:path";
import type { BackupFile, BackupInventory, Call, Commands } from "@orbit/contracts";

type Location = Commands["backupLocation"]["output"];
const unavailable = "This backup is no longer available in the current profile.";

async function readEntry(location: Location, name: string) {
  const path = join(location.folder, name);
  const stat = await lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (!stat?.isFile()) return;
  const identity = {
    dev: String(stat.dev),
    ino: String(stat.ino),
    size: String(stat.size),
    mtimeNs: String(stat.mtimeNs),
    ctimeNs: String(stat.ctimeNs),
  };
  const id = createHash("sha256")
    .update(JSON.stringify([location.profile, path, identity]))
    .digest("hex");
  const file: BackupFile = {
    id,
    name,
    size: Number(stat.size),
    modified: Number(stat.mtimeNs / 1_000_000n),
  };
  return { file, path, identity };
}

async function* entries(location: Location) {
  const directory = await opendir(location.folder);
  for await (const item of directory) {
    const name = process.platform === "win32" ? item.name.toLowerCase() : item.name;
    if (!name.endsWith(".colpkg") || !item.isFile()) continue;
    const entry = await readEntry(location, item.name);
    if (entry) yield entry;
  }
}

export async function listProfileBackups(call: Call): Promise<BackupInventory> {
  const location = await call("backupLocation", {});
  const files: BackupFile[] = [];
  for await (const { file } of entries(location)) files.push(file);
  files.sort((a, b) => {
    if (a.modified !== b.modified || a.name === b.name) return b.modified - a.modified;
    return a.name < b.name ? 1 : -1;
  });
  const { profile, collectionId } = location;
  const summary = await call("backupSummary", { profile, collectionId });
  return { files, ...summary };
}

export async function resolveProfileBackup(call: Call, id: string) {
  const location = await call("backupLocation", {});
  for await (const entry of entries(location)) {
    if (entry.file.id !== id) continue;
    return {
      path: entry.path,
      identity: entry.identity,
      async verify() {
        if ((await readEntry(location, entry.file.name))?.file.id !== id)
          throw new Error(unavailable);
        const current = await call("backupLocation", {});
        if (
          current.collectionId !== location.collectionId ||
          current.folder !== location.folder ||
          current.profile !== location.profile
        )
          throw new Error(unavailable);
      },
    };
  }
  throw new Error(unavailable);
}
