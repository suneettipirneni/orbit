// A manifest is the encrypted packing list for the starting collection.
// It identifies the pieces needed to rebuild each file. Verify the list
// before trusting any filename and verify each piece before using it.
//
//   invitation -> manifest -> ordered pieces -> complete local file
//
// A cache hit means we can skip a download. It does not make those bytes
// trustworthy. An interrupted write or a changed file can survive a restart.

import { createDecipheriv, createHash } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { recordMediaSeed } from "./media.ts";
import {
  checkName,
  digest,
  endpoint,
  objectId,
  objectLimit,
  type Invite,
  type Manifest,
  type SeedFile,
} from "./format.ts";

export function validate(invite: Invite) {
  if (
    (invite.version !== 1 && invite.version !== 2) ||
    typeof invite.token !== "string" ||
    typeof invite.manifest !== "string" ||
    typeof invite.secret !== "string" ||
    !objectId.test(invite.token) ||
    !objectId.test(invite.manifest) ||
    Buffer.from(invite.secret, "base64").length !== 32
  )
    throw Error("Invalid Orbit invitation.");
  return endpoint(invite.url);
}

// Interrupted downloads retain only sealed objects for reuse. Each cache
// hit is checked against the authenticated manifest before decryption.
export async function readSeedManifest(
  invite: Invite,
  folder: string,
  cache: string,
  signal?: AbortSignal,
  source: "relay" | "local" = "relay",
) {
  const url = validate(invite);
  const key = Buffer.from(invite.secret, "base64");
  async function get(id: string, kind: "manifest" | "chunk") {
    signal?.throwIfAborted();
    if (!objectId.test(id)) throw Error("Invalid snapshot identifier.");
    const path = join(cache, id);
    const cached = await lstat(path).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
      return undefined;
    });
    let sealed = cached?.isFile() && cached.size <= objectLimit ? await readFile(path) : undefined;
    if (!sealed || digest(sealed) !== id) {
      if (source === "local") throw Error("Missing or corrupt local seed object.");
      const timeout = AbortSignal.timeout(30000);
      const response = await fetch(new URL("/v1/objects/" + id, url), {
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        headers: { Authorization: "Bearer " + invite.token },
      });
      if (!response.ok)
        throw Error(
          "Snapshot download failed (" + response.status + "). Retry with the same invitation.",
        );
      const length = Number(response.headers.get("content-length"));
      if (!(length >= 28 && length <= objectLimit)) throw Error("Invalid snapshot object size.");
      sealed = Buffer.from(await response.arrayBuffer());
      if (sealed.length !== length || digest(sealed) !== id)
        throw Error("Corrupt snapshot object.");
      // Stage next to the new profile, outside the reusable cache namespace.
      // A partial write never appears at the final digest path.
      const temp = join(folder, ".download");
      await writeFile(temp, sealed, { mode: 0o600, flag: "wx" });
      await rename(temp, path);
    }
    const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from("Orbit/seed/v1/" + kind));
    decipher.setAuthTag(sealed.subarray(-16));
    return Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]);
  }

  const manifest: Manifest = JSON.parse((await get(invite.manifest, "manifest")).toString("utf8"));
  if (
    manifest.version !== 1 ||
    manifest.confirmed?.base !== invite.base ||
    (manifest.confirmed !== undefined &&
      (!manifest.confirmed ||
        !objectId.test(manifest.confirmed.base) ||
        !Number.isSafeInteger(manifest.confirmed.cursor) ||
        manifest.confirmed.cursor <= 0 ||
        !objectId.test(manifest.confirmed.checkpoint))) ||
    manifest.database.name !== "collection.anki2" ||
    typeof manifest.key !== "string" ||
    !objectId.test(manifest.key) ||
    manifest.key === invite.token ||
    !Array.isArray(manifest.media)
  )
    throw Error("Invalid snapshot manifest.");

  // Link recovery stops here. A device with offline edits must never
  // install the starting database over its own queue.
  return { manifest, get, url, key };
}

export async function installSeedFile(
  get: Awaited<ReturnType<typeof readSeedManifest>>["get"],
  file: SeedFile,
  directory: string,
) {
  checkName(file.name);
  const hash = createHash("sha256");
  let size = 0;
  await using output = await open(join(directory, file.name), "wx", 0o600);
  for (const id of file.chunks) {
    const plain = await get(id, "chunk");
    size += plain.length;
    if (size > file.size) throw Error("Invalid snapshot file size.");
    hash.update(plain);
    await output.writeFile(plain);
  }
  if (size !== file.size || hash.digest("hex") !== file.sha256)
    throw Error("Snapshot verification failed.");
  await output.sync();
}

export async function downloadSeed(
  invite: Invite,
  folder: string,
  cache: string,
  signal?: AbortSignal,
  allMedia = false,
) {
  const { manifest, get, url, key } = await readSeedManifest(invite, folder, cache, signal);
  await installSeedFile(get, manifest.database, folder);
  const media = join(folder, "collection.media");
  await mkdir(media, { mode: 0o700 });
  if (allMedia) for (const file of manifest.media) file.background = false;
  const deferred = manifest.media.filter((f) => f.background);
  for (const file of manifest.media) {
    signal?.throwIfAborted();
    if (!file.background) {
      await installSeedFile(get, file, media);
      continue;
    }
    checkName(file.name);
    if (
      file.name.startsWith(".") ||
      !Number.isSafeInteger(file.size) ||
      file.size <= 0 ||
      !objectId.test(file.sha256) ||
      !Array.isArray(file.chunks) ||
      !file.chunks.length ||
      file.chunks.some((id) => !objectId.test(id))
    )
      throw Error("Invalid initial attachment.");
    // Reserve every name on the destination filesystem, including case
    // and Unicode aliases. No placeholder survives the staging directory.
    await writeFile(join(media, file.name), "", { flag: "wx", mode: 0o600 });
  }
  for (const file of deferred) await unlink(join(media, file.name));
  await recordMediaSeed(folder, manifest.media, true);
  const downloaded = [
    invite.manifest,
    ...manifest.database.chunks,
    ...manifest.media.flatMap((file) => (file.background ? [] : file.chunks)),
  ];
  return {
    config: {
      url: url.href,
      token: invite.token,
      key: manifest.key,
      ...(manifest.media.some((file) => file.size > 0) ? { seedKey: key.toString("hex") } : {}),
    },
    confirmed: manifest.confirmed,
    downloaded,
    remaining: deferred.length,
  };
}
