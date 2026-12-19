import { isArm64Executable } from "../src/updates/install.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archive, authenticate, download, latest, newer, payload } from "../src/updates/release.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const key = publicKey.export({ type: "spki", format: "pem" }).toString();
const contents = "signed package";
const release = {
  version: "0.10.0",
  size: contents.length,
  sha256: createHash("sha256").update(contents).digest("hex"),
};
const signed = {
  ...release,
  signature: sign(null, payload(release), privateKey).toString("base64"),
};

test("only newer stable versions qualify", async () => {
  const request = async () => Response.json(signed);
  assert.deepEqual(await latest(key, "0.9.99", request), signed);
  assert.equal(await latest(key, "0.10.0", request), null);
  assert.equal(await latest(key, "1.0.0", request), null);
  for (const version of ["01.2.0", "2.0.0-beta", "2.0", "../2.0.0", "2.0.0/"])
    assert.equal(newer(version, "1.0.0"), false);
  await assert.rejects(latest(key, "0.1.0", async () => new Response("x".repeat(4097))));
  await assert.rejects(latest(key, "0.1.0", async () => new Response(null, { status: 404 })));
});

test("the signature binds the archive, version, length and digest", () => {
  for (const change of [
    { version: "1.2.3" },
    { size: 99 },
    { sha256: "0".repeat(64) },
    { signature: "" },
  ])
    assert.throws(() => authenticate({ ...signed, ...change }, key));
  const other = generateKeyPairSync("ed25519")
    .publicKey.export({ type: "spki", format: "pem" })
    .toString();
  assert.throws(() => authenticate(signed, other));
});

test("rejects truncated, corrupt and oversized packages, reuses only verified downloads", async (context) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-download-"));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, archive);
  for (const data of ["short", contents.toUpperCase(), contents + "!"]) {
    await assert.rejects(
      download(
        release,
        path,
        () => {},
        async () => new Response(data),
      ),
    );
    assert.deepEqual(await readdir(dir), []);
  }
  const progress: number[] = [];
  await download(
    release,
    path,
    (value) => progress.push(value),
    async (url) => {
      assert.equal(
        String(url),
        "https://github.com/suneettipirneni/orbit/releases/download/v0.10.0/" + archive,
      );
      return new Response(contents);
    },
  );
  assert.equal(progress.at(-1), 100);
  await download(
    release,
    path,
    () => {},
    async () => {
      throw Error("redownloaded");
    },
  );
  assert.equal(await readFile(path, "utf8"), contents);
});

test("accepts only complete thin Apple silicon executable headers", () => {
  const header = Buffer.alloc(32);
  header.set(Buffer.from("cffaedfe0c0000010000000002000000", "hex"));
  assert.ok(isArm64Executable(header));
  assert.ok(!isArm64Executable(header.subarray(0, 16)));
  header[4] = 7; // x86_64
  assert.ok(!isArm64Executable(header));
  header[4] = 12;
  header[12] = 6; // dynamic library
  assert.ok(!isArm64Executable(header));
});
