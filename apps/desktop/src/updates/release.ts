import { createHash, createPublicKey, verify } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, rename, rm } from "node:fs/promises";

export const archive = "Orbit-macOS-arm64.zip";
export const manifest = "Orbit-macOS-arm64.json";
const releases = "https://github.com/suneettipirneni/orbit/releases";
export type Release = { version: string; size: number; sha256: string };

export function payload({ version, size, sha256 }: Release) {
  return Buffer.from(JSON.stringify([archive, version, size, sha256]));
}

export function newer(version: string, current: string) {
  const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
  if (!stable.test(version) || !stable.test(current)) return false;
  const installed = current.split(".").map(Number);
  for (const [index, part] of version.split(".").entries()) {
    const difference = Number(part) - installed[index];
    if (difference) return difference > 0;
  }
  return false;
}

export function authenticate(release: Release & { signature: string }, publicKey: string): Release {
  const key = createPublicKey(publicKey);
  if (
    key.asymmetricKeyType !== "ed25519" ||
    typeof release.version !== "string" ||
    !Number.isSafeInteger(release.size) ||
    release.size <= 0 ||
    release.size > 1024 ** 3 ||
    !/^[a-f0-9]{64}$/.test(release.sha256) ||
    !verify(null, payload(release), key, Buffer.from(release.signature, "base64"))
  )
    throw Error("Invalid Orbit update signature.");
  return release;
}

async function* bytes(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return;
      yield chunk.value;
    }
  } finally {
    await reader.cancel();
  }
}

export async function latest(publicKey: string, current: string, request = fetch) {
  const response = await request(releases + "/latest/download/" + manifest, {
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
  });
  if (!response.ok || !response.body) throw Error("Update service unavailable.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of bytes(response.body)) {
    size += chunk.length;
    if (size > 4096) throw Error("Invalid update manifest.");
    chunks.push(chunk);
  }
  const release = authenticate(JSON.parse(Buffer.concat(chunks).toString()), publicKey);
  return newer(release.version, current) ? release : null;
}

export async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const data of createReadStream(path)) hash.update(data);
  return hash.digest("hex");
}

export async function download(
  release: Release,
  path: string,
  progress: (percent: number) => void,
  request = fetch,
) {
  if ((await digest(path).catch(() => null)) === release.sha256) return;
  const response = await request(releases + "/download/v" + release.version + "/" + archive, {
    signal: AbortSignal.timeout(20 * 60_000),
  });
  if (!response.ok || !response.body) throw Error("Download unavailable.");
  const partial = path + ".part";
  const file = await open(partial, "wx", 0o600);
  try {
    let received = 0;
    let last = -1;
    const hash = createHash("sha256");
    try {
      for await (const chunk of bytes(response.body)) {
        received += chunk.length;
        if (received > release.size) throw Error("Update exceeds expected size.");
        hash.update(chunk);
        await file.writeFile(chunk);
        const percent = Math.floor((100 * received) / release.size);
        if (percent !== last) {
          last = percent;
          progress(percent);
        }
      }
    } finally {
      await file.close();
    }
    if (received !== release.size || hash.digest("hex") !== release.sha256)
      throw Error("Update verification failed.");
    await rename(partial, path);
  } finally {
    await rm(partial, { force: true });
  }
}
