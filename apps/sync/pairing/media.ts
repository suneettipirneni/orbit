// The sender already has each picture. The receiver may only have a list
// of encrypted chunks until the background worker fetches them. Record
// that difference explicitly. On the first scan a missing picture on the
// new device must become a download request instead of a deletion.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SeedFile } from "./format.ts";

// A receiver may still need the sealed objects. Keep their identifiers
// in the private journal, separate from the key and host credentials.
export async function recordMediaSeed(folder: string, files: SeedFile[], receiver = false) {
  const directory = join(folder, "orbit-media");
  await mkdir(directory, { mode: 0o700 });
  const records = files.map(({ name, sha256, size, chunks, background }) =>
    receiver && background ? { name, sha256, size, chunks } : { name, sha256 },
  );
  await writeFile(join(directory, "seed.json"), JSON.stringify(records), {
    mode: 0o600,
    flag: "wx",
  });
}
