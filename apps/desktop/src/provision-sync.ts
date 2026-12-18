// Run after the workspace has flushed and closed the source collection.
// A fresh profile prevents Anki sync and Orbit from editing one database.
// The source remains selectable even if the network disappears mid-upload.
import { randomBytes } from "node:crypto";
import { readFile, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { enroll } from "../../sync/enroll.ts";
import { enrollment } from "../../sync/cloudflare/enrollment.ts";
import { reserve } from "../../../packages/study-sync/src/provision/index.ts";

export async function provisionSync(
  folder: string,
  userData: string,
  login: { origin: string; token: string },
  progress: (done: number, total: number) => void = () => {},
) {
  const nonce = randomBytes(32).toString("hex");
  const root = join(userData, "enroll-" + nonce);
  const job = await reserve(login, nonce);
  const { id, url } = job;
  const { mac, relay, invitation } = await enroll(join(folder, "collection.anki2"), root, url);
  const name = basename(folder).slice(0, 55) + " (Sync " + id.slice(0, 8) + ")";
  let publishing = false;
  try {
    const objects = join(relay, "objects");
    const ids = await readdir(objects);
    // Only send public certificates and the encrypted manifest digest.
    // The invitation contains the seed key and must stay on this Mac.
    const { manifest } = JSON.parse(await readFile(invitation, "utf8"));
    const record = { ids, ...JSON.parse(enrollment(relay)), manifest };
    await job.transfer(record, (digest) => readFile(join(objects, digest)), progress);
    await rename(invitation, join(mac, "join.orbit"));
    await rename(join(root, "owner.json"), join(mac, "owner.json"));
    // A dropped response can mean the server already published the
    // collection. Retry the identical operation once. Keep the only copy of
    // its keys in private staging if the outcome is still unknown.
    publishing = true;
    await job.publish(record);
    await rename(mac, join(dirname(folder), name));
    publishing = false;
    return name;
  } finally {
    if (!publishing) await rm(root, { recursive: true, force: true });
  }
}
