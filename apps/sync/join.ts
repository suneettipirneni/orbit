import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { downloadSeed, validate } from "./pairing/download.ts";
import { claim } from "./pairing/claim.ts";
import type { Invite } from "./pairing/format.ts";

// A paired profile only becomes visible after the complete seed authenticates
// and the native engine verifies the database and its stream fingerprint.
export async function joinReplica(invite: Invite, target: string, signal?: AbortSignal) {
  validate(invite);
  const cache = join(dirname(target), ".orbit-pair-" + invite.manifest);
  const exists = await lstat(target).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
    return undefined;
  });
  if (exists) throw Error("Choose a new profile directory. Existing profiles cannot be replaced.");
  await mkdir(cache, { recursive: true, mode: 0o700 });
  if (!(await lstat(cache)).isDirectory()) throw Error("Invalid pairing cache.");
  const stage = await mkdtemp(join(dirname(target), ".orbit-stage-"));
  try {
    await writeFile(join(stage, ".gitignore"), "*\n", { flag: "wx" });
    const device = await claim(invite, cache, target, signal);
    const { config, downloaded } = await downloadSeed(device.invite, stage, cache, signal);
    {
      using db = openCollection(join(stage, "collection.anki2"));
      const stream = db.query("SELECT cursor FROM orbit_stream");
      if (
        stream.length !== 1 ||
        stream[0][0] !== 0 ||
        db.query("PRAGMA quick_check")[0]?.[0] !== "ok"
      )
        throw Error("Invalid snapshot database.");
      const status = db.invoke<{ pending: number; conflicts: number }>("OrbitSync", {
        action: "enable",
        key: config.key,
      });
      if (status.pending || status.conflicts) throw Error("A seed must have a clean outbox.");
    }
    await writeFile(join(stage, "orbit-sync.json"), JSON.stringify(config), {
      mode: 0o600,
      flag: "wx",
    });
    signal?.throwIfAborted();
    await rename(stage, target);
    // The cache may predate this attempt. Only unlink objects verified
    // against this invite. Cleanup failures must not undo a successful join.
    if (device.path) await unlink(device.path).catch(() => {});
    for (const id of downloaded) await unlink(join(cache, id)).catch(() => {});
    await rmdir(cache).catch(() => {});
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [, , file, target] = process.argv;
  if (!file || !target)
    throw Error("Usage: node apps/sync/join.ts join.orbit NEW_PROFILE_DIRECTORY");
  const invite = JSON.parse(await readFile(file, "utf8"));
  await joinReplica(invite, resolve(target));
  console.log("Installed the verified Orbit copy. Open it to catch up on new changes.");
}
