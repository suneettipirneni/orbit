import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { digest } from "../pairing/format.ts";
import { fixture } from "./fixture.ts";

async function devices(t: TestContext) {
  const { config, mac, phone, cleanup, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  function open(profile: string) {
    const directory = join(profile, "collection.media");
    mkdirSync(directory, { recursive: true });
    const media = openOrbitMedia(directory, config);
    cleanup.push(() => media.close());
    return { ...media, path: (name: string) => join(directory, name) };
  }
  return { mac, phone, open, config };
}

test("sealed media survives lost replies, interrupted writes and reopening on both devices", async (t) => {
  const { mac, phone, config, open } = await devices(t);
  const file = "secret illustration.png";
  const content = Buffer.alloc(400000, 37);
  const sender = open(mac);
  writeFileSync(sender.path(file), content);
  const initial = await sender.pending();
  assert.equal(initial.packets.length, 1);
  assert.equal((await sender.status()).pending, 4);
  const packet = initial.packets[0];
  const bytes = Buffer.from(packet.body, "hex");
  assert(!bytes.includes(file));
  assert(!bytes.includes(content.subarray(0, 32)));

  const url = new URL("/v1/media", config.url);
  const request = { method: "POST", body: JSON.stringify({ ...initial, wait: false }) };
  // The relay authenticates before reading a body. Sending a large file
  // here can race the 401 with a socket close while fetch is still writing.
  const denied = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cursor: 0, packets: [], wait: false }),
  });
  assert.equal(denied.status, 401);
  await denied.arrayBuffer();
  const reply = await fetch(url, {
    ...request,
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
  });
  assert.equal(reply.status, 200);
  await reply.arrayBuffer();
  // Drop the acknowledgement. A reopened sender must retry the identical id.
  sender.close();
  const resumed = open(mac);
  assert.deepEqual(await resumed.pending(), initial);
  for (let i = 1; i <= 4; i++) assert.equal((await resumed.step(false)).cursor, i);
  assert.equal((await resumed.status()).pending, 0);

  const remote = open(phone);
  await assert.rejects(remote.apply(2, packet), /Missing media change/);
  bytes[0] ^= 1;
  await assert.rejects(
    remote.apply(1, { ...packet, body: bytes.toString("hex") }),
    /authentication/,
  );
  assert.equal((await remote.status()).cursor, 0);
  const first = await remote.step(false);
  assert(first.more && first.receiving === 1 && !first.changed);
  await remote.apply(1, packet);
  assert(!existsSync(remote.path(file)));
  remote.close();
  // Simulate a process killed after a write but before committing its cursor.
  const folder = join(phone, "orbit-media");
  const part = readdirSync(folder).find((n) => n.endsWith(".part"));
  assert(part);
  writeFileSync(join(folder, part), "torn write", { flag: "a" });
  const receiver = open(phone);
  for (let i = 2; i <= 4; i++) {
    const page = await receiver.step(false);
    assert.equal(page.cursor, i);
    assert.equal(existsSync(receiver.path(file)), i === 4);
    assert.deepEqual(page.keys, i === 4 ? ["media", "media:" + file] : []);
  }
  assert.deepEqual(readFileSync(receiver.path(file)), content);
  assert.deepEqual(await receiver.pending(), { cursor: 4, packets: [] });
  assert.equal((await receiver.status()).receiving, 0);
});

test("concurrent replacements converge and retain both versions, including after deletion", async (t) => {
  const { mac, phone, open } = await devices(t);
  const a = open(mac),
    b = open(phone);
  const name = "chart.png";
  writeFileSync(a.path(name), "base");
  await a.step(false);
  await b.step(false);
  await b.pending();
  // In-place writes do not necessarily change directory timestamps.
  writeFileSync(a.path(name), "mac");
  writeFileSync(b.path(name), "phone");
  for (const device of [a, b]) assert.equal((await device.pending()).packets.length, 1);
  await a.step(false);
  await b.step(false);
  await a.step(false);
  for (const device of [a, b]) {
    assert.equal(readFileSync(device.path(name), "utf8"), "phone");
    assert.deepEqual(await device.status(), { cursor: 3, pending: 0, conflicts: 1, receiving: 0 });
    assert.equal((await device.pending()).packets.length, 0);
  }
  unlinkSync(a.path(name));
  await a.step(false);
  await b.step(false);
  assert(!existsSync(b.path(name)));
  assert.equal((await b.pending()).packets.length, 0);
  for (const profile of [mac, phone]) {
    for (const value of ["mac", "phone"]) {
      const backup = join(profile, "orbit-media", digest(Buffer.from(value)));
      assert.equal(readFileSync(backup, "utf8"), value);
    }
  }
});

test("only regular working files enter the log and empty files are distinct from tombstones", async (t) => {
  const { mac, phone, open } = await devices(t);
  const a = open(mac),
    b = open(phone);
  symlinkSync(join(mac, "collection.anki2"), a.path("link"));
  mkdirSync(a.path("folder"));
  writeFileSync(a.path(".temporary"), "private");
  writeFileSync(a.path("empty"), "");
  assert.equal((await a.pending()).packets.length, 1);
  await a.step(false);
  await b.step(false);
  assert.equal(readFileSync(b.path("empty")).length, 0);
  assert(!existsSync(b.path("link")));
  assert(!existsSync(b.path(".temporary")));
});

test("an edit after the scan stays visible until its own acknowledgement", async (t) => {
  const { mac, phone, open } = await devices(t);
  const a = open(mac),
    b = open(phone);
  const name = "answer.wav";
  writeFileSync(a.path(name), "peer edit");
  const { packets } = await a.pending();
  await a.step(false);
  await b.pending();
  // A response arrives after a new local file was saved. Installing it
  // immediately would silently overwrite the unsent version.
  writeFileSync(b.path(name), "local edit");
  assert.deepEqual(await b.apply(1, packets[0]), { changed: [] });
  assert.equal(readFileSync(b.path(name), "utf8"), "local edit");
  assert.equal((await b.status()).pending, 1);
  await b.step(false);
  await a.step(false);
  assert.equal(readFileSync(a.path(name), "utf8"), "local edit");
  assert.equal((await a.status()).conflicts, 1);
  assert.equal((await b.status()).conflicts, 1);
});

test("a deletion made before the first scan uses the original seed as its base", async (t) => {
  const { mac, phone, open } = await devices(t);
  const name = "original.jpg";
  const original = Buffer.from("seed");
  const { recordMediaSeed } = await import("../pairing/media.ts");
  for (const profile of [mac, phone]) {
    await recordMediaSeed(profile, [
      { name, sha256: digest(original), chunks: [], size: original.length },
    ]);
  }
  const a = open(mac),
    b = open(phone);
  writeFileSync(b.path(name), original);
  assert.equal((await b.pending()).packets.length, 0);
  await a.step(false);
  const page = await b.step(false);
  assert(page.changed && page.conflicts === 0);
  assert(!existsSync(b.path(name)));
  assert.deepEqual(readFileSync(join(phone, "orbit-media", digest(original))), original);
});
