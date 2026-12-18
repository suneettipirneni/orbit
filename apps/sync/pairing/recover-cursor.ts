// Only an explicit recovery may send work from a closed profile. A new
// invitation supplies the replacement grant. The original URL, key and
// receipt history must match before any queued packet can leave.
import { lstat, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  checkRecoveryProfile,
  copyRecoveryMedia,
  recoverOutbox,
  verifyReplicaSeed,
} from "@orbit/collection/native/replica";
import { installSeedFile, readSeedManifest } from "./download.ts";
import type { Invite } from "./format.ts";

export async function recoverCursor(
  source: string,
  invite: Invite,
  stage: string,
  cache: string,
  signal: AbortSignal,
  verify: () => void,
) {
  // Recovery is an explicit transfer. Keep the user's preference for
  // background sync when they eventually open the replacement profile.
  const paused = await lstat(join(source, "orbit-sync.paused")).catch(
    (e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
    },
  );
  if (paused) await writeFile(join(stage, "orbit-sync.paused"), "", { flag: "wx", mode: 0o600 });
  const old = JSON.parse(await readFile(join(source, "orbit-sync.json"), "utf8"));
  if (old.url !== invite.url) throw Error("Use a snapshot from the original relay.");
  const { manifest, key, get } = await readSeedManifest(invite, stage, cache, signal);
  const position = manifest.confirmed;
  if (!position || manifest.key !== old.key || (old.seedKey && old.seedKey !== key.toString("hex")))
    throw Error("Choose a confirmed snapshot of the same enrollment.");
  checkRecoveryProfile(source, manifest.key);
  const config = {
    key: manifest.key,
    url: invite.url,
    token: invite.token,
    seedKey: key.toString("hex"),
  };
  await installSeedFile(get, manifest.database, stage);
  await verifyReplicaSeed(stage, config.key, 0, { position, config, signal });
  const verifyFiles = await copyRecoveryMedia(source, stage);
  verify();
  await recoverOutbox(source, stage, config, signal);
  await verifyFiles();
  verify();
  return { config, remaining: 0, downloaded: [invite.manifest, ...manifest.database.chunks] };
}
