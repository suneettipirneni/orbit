// A successful database copy says nothing about the invitation another
// device will receive. Decrypt the actual local objects through the join
// reader with network fallback disabled. Bind each chunk to both the
// source file and the staged Mac copy before allowing cutover.
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  pendingAnkiMedia,
  migrationInventory,
  verifyReplicaSeed,
} from "@orbit/collection/native/replica";
import { checkName } from "../pairing/format.ts";
import { verifyBootstrap } from "../pairing/grants.ts";
import { readSeedManifest } from "../pairing/download.ts";
import { mediaNames } from "../pairing/source.ts";
import { tree, fileDigest } from "./files.ts";

export async function verifyMigration(
  working: string,
  candidate: string,
  scratch: string,
  relay: string,
  afterSync?: string,
) {
  const check = join(scratch, "check");
  await mkdir(check, { mode: 0o700 });
  const mac = join(candidate, "mac", "User 1");
  await tree(mac, join(check, "profile"));
  const invite = JSON.parse(await readFile(join(candidate, "join.orbit"), "utf8"));
  const config = JSON.parse(await readFile(join(mac, "orbit-sync.json"), "utf8"));
  const { manifest, get } = await readSeedManifest(
    invite,
    scratch,
    join(candidate, "relay", "objects"),
    undefined,
    "local",
  );
  if (
    invite.url !== relay ||
    manifest.key !== config.key ||
    invite.url !== config.url ||
    manifest.confirmed
  )
    throw Error("The staged invitation does not match the new profile.");
  const owner = JSON.parse(await readFile(join(candidate, "owner.json"), "utf8"));
  verifyBootstrap(candidate, owner, config.token, invite);
  const media = new Set<string>();
  for await (const name of mediaNames(join(working, "collection.media"))) media.add(name);
  const unsentMedia = await pendingAnkiMedia(working, media);
  if (afterSync && unsentMedia)
    throw Error("Finish Anki media sync or explicitly migrate local files.");
  let bytes = 0;
  for (const file of [manifest.database, ...manifest.media]) {
    checkName(file.name);
    const hash = createHash("sha256");
    let size = 0;
    for (const chunk of file.chunks) {
      const raw = await get(chunk, "chunk");
      hash.update(raw);
      size += raw.length;
    }
    const attachment = file !== manifest.database;
    const path = attachment ? join("collection.media", file.name) : file.name;
    if (
      size !== file.size ||
      hash.digest("hex") !== file.sha256 ||
      (await fileDigest(join(mac, path))) !== file.sha256
    )
      throw Error("A staged object differs from its encrypted seed.");
    if (attachment) {
      if (!media.delete(file.name) || (await fileDigest(join(working, path))) !== file.sha256)
        throw Error("Attachment differs from the original.");
      bytes += size;
    }
  }
  if (media.size) throw Error("Attachments missing from the seed.");
  const profile = join(check, "profile");
  await verifyReplicaSeed(profile, config.key, 0);
  const original = await migrationInventory(working, { paired: false, afterSync });
  const paired = await migrationInventory(profile, { paired: true });
  if (JSON.stringify(original) !== JSON.stringify(paired))
    throw Error("The paired study data differs from the backup.");
  return { ...original, unsentMedia, media: manifest.media.length, mediaBytes: bytes };
}
