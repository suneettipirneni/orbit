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
import { signRetention, verifyRetention } from "./pairing/membership.ts";
import { objectWriter } from "./pairing/objects.ts";

export async function snapshot(
  root: string,
  objects: string,
  signal = AbortSignal.timeout(30 * 60 * 1000),
  previousReceipt?: string,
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
  if (previousReceipt !== undefined && !owner.signingSeed)
    throw Error("Incremental snapshots require a signed enrollment.");
  const previous =
    previousReceipt !== undefined && owner.signingSeed
      ? verifyRetention(owner.signingSeed, previousReceipt, owner.seed.manifest)
      : undefined;
  const stage = await mkdtemp(join(tmpdir(), "orbit-confirmed-"));
  try {
    const copy = join(stage, "copy");
    await mkdir(copy, { mode: 0o700 });
    const original = { version: 1 as const, url: owner.url, token: device.token, ...owner.seed };
    const { manifest, get, key } = await readSeedManifest(original, stage, stage, signal);
    if (manifest.confirmed || manifest.key !== device.key)
      throw Error("The enrollment seed does not match the desktop.");
    // A later snapshot replaces only the starting database. Always take
    // media and the original inventory from the enrollment manifest. This
    // keeps each new snapshot independently installable without walking a
    // chain of intermediate manifests or replaying the archived prefix.
    let databaseSeed = manifest.database;
    if (previous) {
      const { manifest: prior } = await readSeedManifest(
        { ...original, base: original.manifest, manifest: previous.manifest },
        stage,
        stage,
        signal,
      );
      if (
        prior.key !== manifest.key ||
        prior.confirmed?.cursor !== previous.cursor ||
        prior.confirmed.checkpoint !== previous.checkpoint
      )
        throw Error("The previous snapshot does not match its signed receipt.");
      databaseSeed = prior.database;
    }
    await installSeedFile(get, databaseSeed, stage);
    await verifyReplicaSeed(
      stage,
      device.key,
      0,
      previous && { config: device, position: previous, signal },
    );
    const position = await buildConfirmedCopy(
      stage,
      join(copy, "collection.anki2"),
      device,
      signal,
      previous,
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
  const [, , root, objects, receipt, flag, previous] = process.argv;
  if (
    !root ||
    !objects ||
    process.argv.length > 7 ||
    receipt === "" ||
    receipt === "--from-receipt" ||
    (flag !== undefined && (flag !== "--from-receipt" || !previous || !receipt))
  )
    throw Error(
      "Usage: node apps/sync/snapshot.ts PAIR_DIRECTORY NEW_OBJECT_DIRECTORY [NEW_RECEIPT_FILE [--from-receipt PREVIOUS_RECEIPT_FILE]]",
    );
  const proof = previous ? await readFile(previous, "utf8") : undefined;
  const result = await snapshot(root, objects, undefined, proof).catch((error) => {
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
