// Replace only a missing desktop link using a fresh grant from the owner.
//
//    existing profile -> read local fingerprint -------------------+
//    owner invitation -> claim -> decrypt just the manifest -> compare
//                                                               |
//                                                   publish link if absent
//
// The invitation grants a new session. Copying another device's token
// would make it impossible for the owner to revoke them independently.
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  rmdir,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { checkRecoveryProfile } from "@orbit/collection/native/replica";
import { claim } from "./pairing/claim.ts";
import { readSeedManifest, validate } from "./pairing/download.ts";
import type { Invite } from "./pairing/format.ts";

export async function recoverLink(invite: Invite, profile: string, signal?: AbortSignal) {
  validate(invite);
  if (invite.version !== 2) throw Error("Request a fresh single-use invitation.");
  const target = join(profile, "orbit-sync.json");
  const exists = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (exists) throw Error("This profile already has a link.");
  checkRecoveryProfile(profile);
  signal?.throwIfAborted();
  // Keep the pending claim through a lost response. A retry uses the
  // same credential, even after the relay consumed the invitation.
  const cache = join(profile, ".orbit-recovery-" + invite.manifest);
  await mkdir(cache, { recursive: true, mode: 0o700 });
  if (!(await lstat(cache)).isDirectory()) throw Error("Invalid recovery directory.");
  const stage = await mkdtemp(join(cache, "attempt-"));
  try {
    const device = await claim(invite, cache, profile, signal);
    const { manifest, url, key } = await readSeedManifest(device.invite, stage, stage, signal);
    checkRecoveryProfile(profile, manifest.key);
    const config = {
      url: url.href,
      token: device.invite.token,
      key: manifest.key,
      seedKey: key.toString("hex"),
    };
    const path = join(stage, "link");
    await writeFile(path, JSON.stringify(config), { flag: "wx", mode: 0o600, flush: true });
    signal?.throwIfAborted();
    // A hard link publishes complete bytes atomically and fails if
    // another recovery already won. A rename could overwrite its grant.
    await link(path, target);
    if (device.path) await unlink(device.path).catch(() => {});
  } finally {
    await rm(stage, { recursive: true, force: true });
    await rmdir(cache).catch(() => {});
  }
}

if (import.meta.main) {
  const [, , file, profile] = process.argv;
  if (!file || !profile)
    throw Error("Usage: node apps/sync/recover-link.ts NEW_INVITE EXISTING_PROFILE");
  await recoverLink(JSON.parse(await readFile(file, "utf8")), resolve(profile));
  console.log("Recovered the device link. Open Orbit to resume your original queue.");
}
