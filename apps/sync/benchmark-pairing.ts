// Compare two cold devices joining the same private, authenticated seed.
// Count requests and response bytes up to the first durable local grade,
// then verify all files and the absence of spurious attachment uploads.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { openCollection } from "@orbit/anki-core";
import { openOrbitMedia } from "../../packages/collection/src/native/orbit-media.ts";
import { studySeed } from "./test/backlog-fixture.ts";
import { fixture, grade } from "./test/fixture.ts";
import { joinReplica } from "./join.ts";
import { publishSeed } from "./pairing/publish.ts";
import { credential, manage, verifier } from "./pairing/grants.ts";

test("pair and grade through the Rust relay with a 32 MiB attachment library", async (t) => {
  const { config, owner, mac, phone, relay, startRelay } = fixture(t);
  config.url = owner.url = (await startRelay()).url;
  studySeed(mac, phone, 10000);
  const names = Array.from(
    { length: 128 },
    (_, i) => "audio-" + String(i).padStart(3, "0") + ".mp3",
  );
  const source = join(mac, "collection.media");
  for (const [i, name] of names.entries())
    writeFileSync(join(source, name), Buffer.alloc(256 * 1024, i));
  const seed = await publishSeed(mac, relay, { ...config, token: credential() });
  const send = globalThis.fetch;
  let requests = 0,
    bytes = 0;
  // 50 ms RTT and 20 Mbps. Use real transfers, native writes and disk
  // verification. Exclude invitation generation and operator commands.
  t.mock.method(globalThis, "fetch", async (...args: Parameters<typeof fetch>) => {
    requests++;
    await wait(25);
    const response = await send(...args);
    const size = Number(response.headers.get("content-length"));
    bytes += size;
    await wait(25 + size / 2500);
    return response;
  });
  for (const allMedia of [false, true]) {
    const invite = { ...seed, token: credential() };
    await manage(owner, { action: "invite", verifier: verifier(invite.token) });
    const target = join(relay, "..", allMedia ? "full" : "background");
    requests = bytes = 0;
    const start = performance.now();
    const remaining = await joinReplica(invite, target, undefined, { allMedia });
    assert.equal(remaining, allMedia ? 0 : names.length);
    using db = openCollection(join(target, "collection.anki2"));
    assert.deepEqual(db.query("SELECT count(*) FROM cards"), [[10003]]);
    grade(db, "easy");
    assert.deepEqual(db.query("SELECT ease FROM revlog"), [[4]]);
    const first = { ms: Math.round(performance.now() - start), requests, bytes };
    const link = JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8"));
    const folder = join(target, "collection.media");
    const receiver = openOrbitMedia(folder, link);
    try {
      receiver.prioritize(["[sound:" + names.at(-1) + "]"]);
      const page = await receiver.step(false);
      assert.equal(page.cursor, 0);
      assert.equal(page.pending, 0);
      assert.deepEqual(readFileSync(join(folder, names.at(-1)!)), Buffer.alloc(256 * 1024, 127));
      const firstAudio = Math.round(performance.now() - start);
      for (let i = 1; i < remaining; i++) await receiver.step(false);
      const complete = Math.round(performance.now() - start);
      // Each file is one object. When the relay has no ordered changes,
      // a single response per file should cover both checks.
      if (!allMedia) assert.equal(requests - first.requests, names.length);
      assert.deepEqual(await receiver.status(), {
        pending: 0,
        cursor: 0,
        receiving: 0,
        conflicts: 0,
      });
      for (const name of names)
        assert.deepEqual(readFileSync(join(source, name)), readFileSync(join(folder, name)));
      console.log({
        allMedia,
        first,
        firstAudioMs: allMedia ? first.ms : firstAudio,
        completeMs: allMedia ? first.ms : complete,
      });
    } finally {
      receiver.close();
    }
  }
});
