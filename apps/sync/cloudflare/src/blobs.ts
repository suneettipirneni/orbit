import { digest, hash, requireThat } from "./common";

export class Blobs {
  constructor(
    private bucket: R2Bucket,
    private host: string,
  ) {}

  // Pairing objects and log payloads use separate prefixes. Public GETs
  // accept only a digest and can never fetch the enrollment registry.
  async get(kind: "seed" | "log", id: string) {
    requireThat(digest.test(id), 404);
    const object = await this.bucket.get(this.host + "/" + kind + "/" + id);
    requireThat(object && object.size <= 8 * 1024 * 1024, kind === "seed" ? 404 : 502);
    const bytes = Buffer.from(await object.arrayBuffer());
    requireThat(hash(bytes) === id && (kind !== "seed" || bytes.length >= 28), 502);
    return bytes;
  }

  // Write ciphertext before publishing a pointer. A crash can leave
  // unreferenced bytes but never an acknowledged row with a pending PUT.
  async stage(body: string) {
    const bytes = Buffer.from(body, "hex");
    const key = hash(bytes);
    if (bytes.length < 32768) return { key, inline: body };
    await this.bucket.put(this.host + "/log/" + key, bytes, { sha256: key });
    return { key, inline: null };
  }
}
