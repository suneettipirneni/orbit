import { constants } from "node:fs";
import {
  access,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";

const marker = "restore-v1.json";
const stagingMarker = "orbit-restore-stage-v1";
const database = "collection.anki2";
const media = "collection.media";

async function exists(path: string) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function createRestoreStage(folder: string) {
  const stage = await mkdtemp(join(folder, ".orbit-restore-"));
  try {
    await writeFile(join(stage, stagingMarker), "", { flag: "wx" });
    return stage;
  } catch (error) {
    await rm(stage, { recursive: true, force: true });
    throw error;
  }
}

// Rollback can run on startup, before the collection owner is available
// to check pairing. A stale restore record must never swap files under
// a profile that has since joined Orbit. Keep the recovery files intact
// for inspection, including when only the media journal survived.
async function requireLocalProfile(folder: string) {
  const entries = await readdir(folder);
  if (entries.includes("orbit-sync.json") || entries.includes("orbit-media"))
    throw Error("Orbit Sync protects this profile. Restore into a separate local profile.");
}

// Only run while the profile owner has released the database and media.
export async function installCollection(folder: string, stage: string) {
  await requireLocalProfile(folder);
  const source = join(stage, "incoming");
  const old = join(stage, "previous");
  await mkdir(old);
  const oldMedia = join(folder, media);
  const hasMedia = await exists(oldMedia);
  const withMedia = (await readdir(join(source, media))).length > 0;
  if (hasMedia && withMedia) {
    if (!(await lstat(oldMedia)).isDirectory())
      throw new Error("The profile media directory is unavailable.");
    // Keep local attachments omitted by the package, including media-free backups.
    const incoming = join(source, media);
    for (const entry of await readdir(oldMedia)) {
      if (!(await exists(join(incoming, entry))))
        await cp(join(oldMedia, entry), join(incoming, entry), {
          recursive: true,
          verbatimSymlinks: true,
          mode: constants.COPYFILE_FICLONE,
        });
    }
  }
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    if (await exists(join(folder, database + suffix)))
      throw new Error("The collection is still open. Try importing again.");
  }
  await cp(join(folder, database), join(old, database), { mode: constants.COPYFILE_FICLONE });
  const record = JSON.stringify({ hasMedia, withMedia });
  await writeFile(join(stage, "pending"), record, { flag: "wx" });
  await rename(join(stage, "pending"), join(stage, marker));
  if (withMedia) {
    if (hasMedia) await rename(oldMedia, join(old, media));
    await rename(join(source, media), oldMedia);
  }
  await rename(join(source, database), join(folder, database));
}

export async function rollbackInstall(folder: string, stage: string) {
  if (!(await exists(join(stage, marker)))) return;
  await requireLocalProfile(folder);
  const { hasMedia, withMedia } = JSON.parse(await readFile(join(stage, marker), "utf8"));
  if (typeof hasMedia !== "boolean" || typeof withMedia !== "boolean")
    throw new Error("Invalid collection recovery record.");
  const previous = join(stage, "previous");
  if (await exists(join(previous, database)))
    await rename(join(previous, database), join(folder, database));
  if (withMedia && ((await exists(join(previous, media))) || !hasMedia)) {
    await rm(join(folder, media), { recursive: true, force: true });
    if (hasMedia) await rename(join(previous, media), join(folder, media));
  }
  await rm(join(stage, marker));
}

export async function commitInstall(stage: string) {
  await rm(join(stage, marker));
}

export async function recoverCollections(base: string) {
  for (const profile of await readdir(base, { withFileTypes: true })) {
    if (!profile.isDirectory()) continue;
    const folder = join(base, profile.name);
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^\.orbit-restore-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
      const stage = join(folder, entry.name);
      // Older versions recorded only replacements that had begun changing live files.
      if (await exists(join(stage, marker))) await rollbackInstall(folder, stage);
      else if (!(await exists(join(stage, stagingMarker)))) continue;
      await rm(stage, { recursive: true, force: true });
    }
  }
}
