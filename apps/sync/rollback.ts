// Rollback is a fork. Neither the original Anki profile nor the paired
// profile changes providers. A new data root prevents the local copy from
// inheriting saved Anki credentials from a sibling profile's preferences.
import { mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { stageLocalFork, withClosedReplica } from "@orbit/collection/native/replica";

export async function rollback(profile: string, destination: string) {
  const source = await realpath(profile);
  const root = resolve(destination);
  const parent = await realpath(dirname(root));
  if (parent === source || parent.startsWith(source + sep))
    throw Error("Choose a new data root outside the paired profile.");
  const { key } = JSON.parse(await readFile(join(source, "orbit-sync.json"), "utf8"));
  if (typeof key !== "string") throw Error("Missing paired profile key.");
  const local = join(root, "User 1");
  await mkdir(root, { mode: 0o700 });
  try {
    await writeFile(join(root, ".gitignore"), "*\n", { flag: "wx", mode: 0o600 });
    const scratch = join(root, ".private"),
      stage = join(root, ".local");
    await mkdir(scratch, { mode: 0o700 });
    await mkdir(stage, { mode: 0o700 });
    return await withClosedReplica(source, async (verify) => {
      const report = await stageLocalFork(source, scratch, stage, key);
      await rm(scratch, { recursive: true });
      verify();
      await rename(stage, local);
      return { local, ...report };
    });
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

if (import.meta.main) {
  const [, , profile, destination] = process.argv;
  if (!profile || !destination || process.argv.length !== 4)
    throw Error("Usage: node apps/sync/rollback.ts CLOSED_PAIRED_PROFILE NEW_DATA_ROOT");
  console.log("Created a local-only copy.", await rollback(profile, destination));
  console.log(
    "Keep the paired profile for pending work and conflicts. Reconcile copies before signing into Anki.",
  );
}
