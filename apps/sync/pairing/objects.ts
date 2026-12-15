// Both initial enrollment and later confirmed snapshots use the same
// bounded objects. A fresh nonce per object lets a later manifest reuse
// the original encrypted media without re-encrypting those files.
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkName, chunkSize, digest, objectLimit, type SeedFile } from "./format.ts";

export function objectWriter(objects: string, secret: Buffer) {
  async function put(bytes: Buffer, kind: "manifest" | "chunk") {
    if (bytes.length > objectLimit - 28)
      throw Error("Snapshot manifest exceeds the 8 MiB pairing limit.");
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secret, nonce);
    cipher.setAAD(Buffer.from("Orbit/seed/v1/" + kind));
    const sealed = Buffer.concat([
      nonce,
      cipher.update(bytes),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    const id = digest(sealed);
    await writeFile(join(objects, id), sealed, { mode: 0o600, flag: "wx", flush: true });
    return id;
  }
  async function store(directory: string, name: string): Promise<SeedFile> {
    checkName(name);
    const hash = createHash("sha256");
    const chunks: string[] = [];
    let size = 0;
    await using file = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW);
    const stream = file.createReadStream({ highWaterMark: chunkSize, autoClose: false });
    for await (const bytes of stream) {
      hash.update(bytes);
      size += bytes.length;
      chunks.push(await put(bytes, "chunk"));
    }
    return { name, size, sha256: hash.digest("hex"), chunks };
  }
  return { store, put };
}
