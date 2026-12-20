// Collection recovery never rewinds the separate attachment cursor. The
// media journal can contain uploads, partially received files and conflict
// copies. Capture the SQLite state through its backup API (including WAL)
// and copy the immutable objects and any not-yet-scanned working files.
import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

export async function copyRecoveryMedia(profile: string, stage: string) {
  const stamps = new Map<string, bigint>();
  for (const dir of ["collection.media", "orbit-media"]) {
    const from = join(profile, dir),
      to = join(stage, dir);
    await mkdir(to, { recursive: true, mode: 0o700 });
    const before = await lstat(from, { bigint: true });
    if (!before.isDirectory()) throw Error("Expected an attachment directory.");
    stamps.set(from, before.ctimeNs);
    for (const entry of await readdir(from, { withFileTypes: true })) {
      if (dir === "orbit-media" && /^state\.sqlite-(wal|shm|journal)$/.test(entry.name)) continue;
      const path = join(from, entry.name);
      const dest = join(to, entry.name);
      if (!entry.isFile()) throw Error("Recovery requires regular attachment files.");
      if (dir === "orbit-media" && entry.name === "state.sqlite") {
        using db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
        db.exec("PRAGMA trusted_schema=OFF");
        await backup(db, dest);
      } else {
        stamps.set(path, (await lstat(path, { bigint: true })).ctimeNs);
        await copyFile(path, dest, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
      }
    }
  }
  return async () => {
    for (const [path, stamp] of stamps) {
      if ((await lstat(path, { bigint: true })).ctimeNs !== stamp)
        throw Error("Attachments changed during recovery. Close Orbit and retry.");
    }
  };
}
