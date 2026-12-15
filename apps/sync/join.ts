// A joining device needs two things. The seed is the starting database.
// The log records later changes and the decisions made about them.
//
//   invitation -> claim device -> download into staging -> verify -> install
//                                     |                              |
//                                retry here                    replay from receipt
//
// A completed download is still private until the database and the record
// of outstanding media are usable. If pairing stops early, retry from the
// saved encrypted objects without presenting a half-built profile.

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
import { verifyReplicaSeed } from "@orbit/collection/native/replica";
import { downloadSeed, validate } from "./pairing/download.ts";
import { claim } from "./pairing/claim.ts";
import type { Invite } from "./pairing/format.ts";

// Publish only after verifying the study database, the invitation and the
// journal that owns any remaining media. Never expose a partial database.
export async function joinReplica(
  invite: Invite,
  target: string,
  signal?: AbortSignal,
  options: { allMedia?: boolean } = {},
) {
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
    const { config, downloaded, remaining, confirmed } = await downloadSeed(
      device.invite,
      stage,
      cache,
      signal,
      options.allMedia,
    );
    await verifyReplicaSeed(
      stage,
      config.key,
      remaining,
      confirmed && { position: confirmed, config, signal: signal ?? AbortSignal.timeout(30000) },
    );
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
    return remaining;
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [, , file, target, flag] = process.argv;
  if (!file || !target || (flag && flag !== "--all-media"))
    throw Error("Usage: node apps/sync/join.ts join.orbit NEW_PROFILE_DIRECTORY [--all-media]");
  const invite = JSON.parse(await readFile(file, "utf8"));
  const remaining = await joinReplica(invite, resolve(target), undefined, {
    allMedia: flag === "--all-media",
  });
  if (remaining) console.log(remaining, "attachments will download when Orbit opens.");
  console.log("Installed the verified Orbit copy. Open it to catch up on new changes.");
}
