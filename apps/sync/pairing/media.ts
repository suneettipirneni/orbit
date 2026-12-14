import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { SeedFile } from "./format.ts";

// Both peers start the incremental media log at the same confirmed hashes.
// Never persist the invitation, manifest key or encrypted object list here.
export async function recordMediaSeed(folder: string, files: SeedFile[]) {
  const directory = join(folder, "orbit-media");
  await mkdir(directory, { mode: 0o700 });
  const records = files.map(({ name, sha256 }) => ({ name, sha256 }));
  await writeFile(join(directory, "seed.json"), JSON.stringify(records), {
    mode: 0o600,
    flag: "wx",
  });
}
