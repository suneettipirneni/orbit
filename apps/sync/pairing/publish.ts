// Publishing works from the contents toward the invitation. Each object
// gets its ID from its encrypted bytes, so those IDs must be known before
// we can describe a file in the manifest.
//
//   file -> chunks -> encrypt -> object IDs -> encrypted manifest -> invite
//
// The invite needs just enough information to start the reverse journey.
// Keep the private names and the order of the pieces inside the manifest.

import type { RotationSource } from "@orbit/collection/native/replica";
import { createHmac, randomBytes } from "node:crypto";
import { createSeedWriter } from "@orbit/anki-core";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { recordMediaSeed } from "./media.ts";
import { chunkSize, endpoint, type Invite, type Manifest, type SeedFile } from "./format.ts";

// Pairing uses a fresh key, separate from the long-lived change stream.
// Both publishers use the shared core's nonce || ciphertext || tag format.
export async function publishSeed(
  folder: string,
  relay: string,
  config: { key: string; url: string; token: string },
  rotation?: { confirmed: ReadonlyMap<string, string>; previous: RotationSource },
): Promise<Invite> {
  const url = endpoint(config.url).href;
  const objects = join(relay, "objects");
  await mkdir(objects, { mode: 0o700 });
  const secret = randomBytes(32);
  const writer = createSeedWriter(objects, secret);
  const database = await writer.file(join(folder, "collection.anki2"));
  const media: SeedFile[] = [];
  const directory = join(folder, "collection.media");
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile()) throw Error("Expected a flat media directory.");
    media.push(await writer.file(join(directory, entry.name)));
  }
  const confirmed = rotation?.confirmed;
  if (
    confirmed &&
    (confirmed.size !== media.length ||
      media.some((file) => confirmed.get(file.name) !== file.sha256))
  )
    throw Error("Attachments changed since the last sync. Scan and sync again before rotation.");
  // Bound first open by the study database. Keep small seeds entirely
  // offline-ready and leave unsupported dot files and empty files eager.
  // Older readers ignore the hint and still restore the complete seed.
  if (media.length > 8 || media.reduce((n, f) => n + f.size, 0) > 2 * chunkSize) {
    for (const file of media) if (file.size && !file.name.startsWith(".")) file.background = true;
  }
  // The invite is the commit point. Never hand out a manifest until all
  // referenced objects are durable files in the private relay directory.
  const snapshot: Manifest = { version: 1, key: config.key, database, media };
  if (rotation) {
    // Only a device with the previous key and both exact receipts can
    // match this transition. Never serialize the old key or its history.
    // This checks continuity, not who sent the invitation. Every former
    // member knows the old key, so the owner must deliver it privately.
    const { key, collection, media } = rotation.previous;
    snapshot.predecessor = createHmac("sha256", Buffer.from(key, "ascii"))
      .update(
        [
          "Orbit/rotation/v1",
          config.key,
          collection.cursor,
          collection.checkpoint,
          media.cursor,
          media.checkpoint,
        ].join("\n"),
        "ascii",
      )
      .digest("hex");
  }
  const manifest = await writer.manifest(snapshot);
  await recordMediaSeed(folder, media);
  return { version: 2, url, token: config.token, manifest, secret: secret.toString("base64") };
}
