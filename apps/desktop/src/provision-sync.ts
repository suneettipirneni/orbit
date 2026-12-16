// Run after the workspace has flushed and closed the source collection.
// A fresh profile prevents Anki sync and Orbit from editing one database.
// The source remains selectable even if the network disappears mid-upload.
import { randomBytes } from "node:crypto";
import { readFile, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { enroll } from "../../sync/enroll.ts";
import { enrollment } from "../../sync/cloudflare/enrollment.ts";
import { objectId } from "../../sync/pairing/format.ts";

export async function provisionSync(
  folder: string,
  userData: string,
  login: { origin: string; token: string },
  progress: (done: number, total: number) => void = () => {},
) {
  const nonce = randomBytes(32).toString("hex");
  const root = join(userData, "enroll-" + nonce);
  const endpoint = login.origin + "/api/provision/" + nonce;
  async function send(method: string, body?: string | Buffer, object?: string) {
    const response = await fetch(endpoint + (object ? "/" + object : ""), {
      method,
      body: Buffer.isBuffer(body) ? new Uint8Array(body) : body,
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(60000),
      headers: {
        origin: login.origin,
        "x-orbit-desktop": "1",
        authorization: "Bearer " + login.token,
        "content-type": object ? "application/octet-stream" : "application/json",
      },
    });
    if (!response.ok)
      throw Error(
        "Orbit Sync could not save this collection. Check your connection and beta access.",
      );
    return response;
  }
  const { id } = await (await send("GET")).json();
  if (typeof id !== "string" || !objectId.test(id)) throw Error("Invalid collection ID.");
  const url = login.origin + "/c/" + id + "/v1/changes";
  const { mac, relay, invitation } = await enroll(join(folder, "collection.anki2"), root, url);
  const name = basename(folder).slice(0, 55) + " (Sync " + id.slice(0, 8) + ")";
  let publishing = false;
  try {
    const objects = join(relay, "objects");
    const ids = await readdir(objects);
    let done = 0;
    for (const digest of ids) {
      if (!objectId.test(digest)) throw Error("Unexpected snapshot file.");
      await send("PUT", await readFile(join(objects, digest)), digest);
      progress(++done, ids.length);
    }
    // Only send public certificates and the encrypted manifest digest.
    // The invitation contains the seed key and must stay on this Mac.
    const { manifest } = JSON.parse(await readFile(invitation, "utf8"));
    const record = JSON.stringify({ ...JSON.parse(enrollment(relay)), manifest });
    await rename(invitation, join(mac, "join.orbit"));
    await rename(join(root, "owner.json"), join(mac, "owner.json"));
    // A dropped response can mean the server already published the
    // collection. Retry the identical operation once. Keep the only copy of
    // its keys in private staging if the outcome is still unknown.
    publishing = true;
    const publish = async () => {
      const response = await send("POST", record);
      if ((await response.json()).id !== id) throw Error("Unexpected collection ID.");
    };
    await publish().catch(() => publish());
    await rename(mac, join(dirname(folder), name));
    publishing = false;
    return name;
  } finally {
    if (!publishing) await rm(root, { recursive: true, force: true });
  }
}
