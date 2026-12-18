// Rotation is an explicit cutover. A revoked device can still read any
// ciphertext it saved with the old key. Keep new changes on a separate
// relay with fresh credentials, an independent seed and a new stream key.
//
//    old relay (paused) -> verify both receipts -> private enrollment
//    old profiles stay intact                     owner deploys new relay
//
// The operator must account for offline devices before pausing. The
// server cannot detect an answer that a disconnected phone has never sent.
import { readFile, realpath } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { withClosedReplica } from "@orbit/collection/native/replica";
import { enroll } from "./enroll.ts";
import { manage, verifier, type Owner } from "./pairing/grants.ts";
import { endpoint, objectId } from "./pairing/format.ts";
import { pausedHistory } from "./service.ts";

export async function rotate(directory: string, destination: string, url: string) {
  const root = await realpath(directory);
  const parent = await realpath(dirname(resolve(destination)));
  if (parent === root || parent.startsWith(root + sep))
    throw Error("Choose a destination outside the current enrollment.");
  const profile = join(root, "mac", "User 1");
  const owner: Owner = JSON.parse(await readFile(join(root, "owner.json"), "utf8"));
  const device = JSON.parse(await readFile(join(profile, "orbit-sync.json"), "utf8"));
  if (
    !owner.seed ||
    typeof device.key !== "string" ||
    typeof device.token !== "string" ||
    !objectId.test(device.key) ||
    !objectId.test(device.token) ||
    owner.url !== device.url ||
    owner.device !== verifier(device.token).slice(0, 16)
  )
    throw Error("Use the original trusted desktop and its matching owner file.");
  if (endpoint(url).href === endpoint(owner.url).href)
    throw Error("Choose a separate relay endpoint for the new generation.");

  const history = await pausedHistory(owner);
  async function verify() {
    const sessions = await manage(owner, { action: "list" });
    if (!sessions.some((session) => session.id === owner.device && session.status === "active"))
      throw Error("The source desktop must still be authorized.");
    const latest = await pausedHistory(owner);
    if (
      latest.revision !== history.revision ||
      latest.collection.cursor !== history.collection.cursor ||
      latest.media.cursor !== history.media.cursor ||
      latest.collection.checkpoint !== history.collection.checkpoint ||
      latest.media.checkpoint !== history.media.checkpoint
    )
      throw Error("Relay state changed during rotation. Verify the source and retry.");
  }
  await verify();
  return withClosedReplica(profile, (verifyLocal) =>
    enroll(join(profile, "collection.anki2"), destination, url, {
      source: { ...history, key: device.key },
      async verify() {
        await verify();
        verifyLocal();
      },
    }),
  );
}

if (import.meta.main) {
  const [, , root, destination, url] = process.argv;
  if (!root || !destination || !url)
    throw Error("Usage: node apps/sync/rotate.ts CURRENT_ENROLLMENT NEW_DIRECTORY NEW_RELAY_URL");
  const { counts } = await rotate(root, destination, url).catch((error) => {
    // JSON parsers may quote the owner secret in malformed input.
    if (error instanceof SyntaxError)
      throw Error("Check the owner and device configuration files.");
    throw error;
  });
  console.log("Prepared a new private enrollment. The original relay remains paused.", counts);
}
