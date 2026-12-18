// A preview is local. We need to know whether both copies of moon.jpg
// contain the same bytes, but the report should reveal neither filename
// nor contents. Stream each file through SHA-256 and compare the results
// only on this machine.

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { mediaNames } from "../source.ts";
import { Identities } from "@orbit/collection/native/replica";

export async function fingerprint(path: string, copy?: string) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile()) throw Error("Expected a regular file.");
    const hash = createHash("sha256");
    // Only copy selected attachments, from the very handle being
    // hashed. No later path lookup can substitute another picture.
    await using target = copy ? await open(copy, "wx", 0o600) : undefined;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      hash.update(chunk);
      if (target) await target.writeFile(chunk);
    }
    const after = await lstat(path, { bigint: true });
    if (before.dev !== after.dev || before.ino !== after.ino || before.ctimeNs !== after.ctimeNs)
      throw Error("A file changed during comparison. Close both apps and try again.");
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}

export async function inventory(directory: string) {
  const files = new Identities<string>();
  const originals = new Map<string, string>();
  const signature = createHash("sha256");
  // Directory order can change after a copy. Bind the review to a
  // deterministic sequence of names and bytes, including unused media.
  const names: string[] = [];
  for await (const name of mediaNames(directory)) names.push(name);
  for (const name of names.sort()) {
    const digest = await fingerprint(join(directory, name));
    const key = name.normalize("NFC").toLowerCase();
    if (files.get(key) !== undefined)
      throw Error("Resolve duplicate media names before comparing these libraries.");
    files.add(key, digest);
    originals.set(key, name);
    signature.update(JSON.stringify([name, digest]));
  }
  return { directory, files, originals, signature: signature.digest("hex") };
}
