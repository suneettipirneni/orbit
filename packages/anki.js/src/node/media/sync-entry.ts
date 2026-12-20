import {
  constants,
  copyFileSync,
  linkSync,
  lstatSync,
  statSync,
  unlinkSync,
  type BigIntStats,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sameMediaFile } from "./file-source.ts";

// Anki holds BEGIN IMMEDIATE on collection.media.db2 while choosing a name and
// recording the checksum. Keep the same lock across publication and registration.
export function registerMedia(
  directory: string,
  name: string,
  staged: string,
  sha1: string,
  expected?: BigIntStats,
) {
  const db = new DatabaseSync(directory + ".db2", { allowExtension: false });
  const path = join(directory, name);
  let linked = false;
  try {
    db.exec("PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; BEGIN IMMEDIATE");
    try {
      const current = lstatSync(path, { bigint: true, throwIfNoEntry: false });
      if (expected ? !current || !sameMediaFile(current, expected) : current) return false;
      if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='media'").get()) {
        db.exec(`
          CREATE TABLE media (fname TEXT NOT NULL PRIMARY KEY, csum TEXT, mtime INT NOT NULL, dirty INT NOT NULL) WITHOUT ROWID;
          CREATE INDEX idx_media_dirty ON media(dirty) WHERE dirty=1;
          CREATE TABLE meta (dirMod INT, lastUsn INT);
          INSERT INTO meta VALUES (0, 0)
        `);
      }
      if (!current) {
        try {
          linkSync(staged, path);
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "EEXIST") return false;
          if (code !== "ENOTSUP" && code !== "EPERM" && code !== "ENOSYS") throw error;
          copyFileSync(staged, path, constants.COPYFILE_EXCL);
        }
        linked = true;
        unlinkSync(staged);
      }
      const mtime = Math.floor(statSync(path).mtimeMs / 1000);
      db.prepare(`
        INSERT INTO media (fname, csum, mtime, dirty) VALUES (?, ?, ?, 1)
        ON CONFLICT(fname) DO UPDATE SET csum=excluded.csum, mtime=excluded.mtime, dirty=1
        WHERE media.csum IS NOT excluded.csum
      `).run(name, sha1, mtime);
      db.exec("COMMIT");
      return true;
    } catch (error) {
      if (linked) unlinkSync(path);
      throw error;
    } finally {
      if (db.isTransaction) db.exec("ROLLBACK");
    }
  } finally {
    db.close();
  }
}
