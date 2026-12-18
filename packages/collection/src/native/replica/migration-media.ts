// Anki's media journal uses SHA-1 to identify local files. A clean dirty
// flag alone misses a file edited since the last scan. Compare the actual
// bytes and include queued deletions, additions and unscanned removals.
// The enrollment's independent SHA-256 check protects the transferred bytes.
import { createHash } from "node:crypto";
import { existsSync, createReadStream } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export async function pendingAnkiMedia(folder: string, names: ReadonlySet<string>) {
  const path = join(folder, "collection.media.db2");
  if (!existsSync(path)) return names.size;
  using db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  const unseen = new Set(names);
  let pending = 0;
  for (const { fname, csum, dirty } of db.prepare("SELECT fname,csum,dirty FROM media").iterate()) {
    const name = String(fname);
    const present = unseen.delete(name);
    if (dirty || present !== (csum !== null)) {
      pending++;
    } else if (present) {
      const hash = createHash("sha1");
      for await (const bytes of createReadStream(join(folder, "collection.media", name)))
        hash.update(bytes);
      if (hash.digest("hex") !== csum) pending++;
    }
  }
  return pending + unseen.size;
}
