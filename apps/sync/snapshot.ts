// A joining desktop can start from a later confirmed collection without
// retiring any older cursor. The operator copies only the encrypted output
// to the host. All scratch data stays on the trusted owner's machine.
//
//   original manifest ----> original encrypted media (unchanged)
//          |                              |
//   clean database + relay log -> new manifest + database objects
//
// The new manifest is the commit point. Never change the owner's default
// seed. Older clients and interrupted joins still need the original.
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildConfirmedCopy, verifyReplicaSeed } from "@orbit/collection/native/replica";
import { installSeedFile, readSeedManifest } from "./pairing/download.ts";
import { type Owner, verifier } from "./pairing/grants.ts";
import { objectId } from "./pairing/format.ts";
import { signRetention } from "./pairing/membership.ts";
import { objectWriter } from "./pairing/objects.ts";

export async function snapshot(
  root: string,
  objects: string,
  signal = AbortSignal.timeout(30 * 60 * 1000),
) {
  const owner: Owner = JSON.parse(await readFile(join(root, "owner.json"), "utf8"));
  const device = JSON.parse(await readFile(join(root, "mac", "User 1", "orbit-sync.json"), "utf8"));
  if (
    !owner.seed ||
    device.url !== owner.url ||
    !objectId.test(device.token) ||
    verifier(device.token).slice(0, 16) !== owner.device
  )
    throw Error("Use the original enrolled desktop and its matching owner file.");
  const stage = await mkdtemp(join(tmpdir(), "orbit-confirmed-"));
  try {
    const copy = join(stage, "copy");
    await mkdir(copy, { mode: 0o700 });
    const { manifest, get, key } = await readSeedManifest(
      { version: 1, url: owner.url, token: device.token, ...owner.seed },
      stage,
      stage,
      signal,
    );
    if (manifest.confirmed || manifest.key !== device.key)
      throw Error("The enrollment seed does not match the desktop.");
    await installSeedFile(get, manifest.database, stage);
    await verifyReplicaSeed(stage, device.key, 0);
    const position = await buildConfirmedCopy(
      stage,
      join(copy, "collection.anki2"),
      device,
      signal,
    );
    await verifyReplicaSeed(copy, device.key, 0, { config: device, position, signal });
    await mkdir(objects, { mode: 0o700 });
    try {
      const { store, put } = objectWriter(objects, key);
      const database = await store(copy, "collection.anki2");
      signal.throwIfAborted();
      const confirmed = { base: owner.seed.manifest, ...position };
      const id = await put(
        Buffer.from(JSON.stringify({ ...manifest, database, confirmed })),
        "manifest",
      );
      const retention =
        owner.signingSeed &&
        signRetention(owner.signingSeed, position, id, [
          owner.seed.manifest,
          ...manifest.database.chunks,
          ...database.chunks,
          ...manifest.media.flatMap((file) => file.chunks),
        ]);
      return { manifest: id, cursor: position.cursor, retention };
    } catch (error) {
      await rm(objects, { recursive: true, force: true });
      throw error;
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [, , root, objects, receipt] = process.argv;
  if (!root || !objects)
    throw Error(
      "Usage: node apps/sync/snapshot.ts PAIR_DIRECTORY NEW_OBJECT_DIRECTORY [NEW_RECEIPT_FILE]",
    );
  const result = await snapshot(root, objects).catch((error) => {
    if (error instanceof SyntaxError) throw Error("Check the enrollment files.");
    throw error;
  });
  if (receipt) {
    if (!result.retention) throw Error("Retention requires a signed enrollment.");
    await writeFile(receipt, result.retention, { flag: "wx", mode: 0o600, flush: true });
  }
  console.log("Confirmed collection through", result.cursor);
  console.log("Snapshot manifest", result.manifest);
}
