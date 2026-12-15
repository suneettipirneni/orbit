import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection, openMediaJournal } from "@orbit/anki-core";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { digest } from "../pairing/format.ts";
import { joinReplica } from "../join.ts";
import { credential, manage } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import { fixture, grade } from "./fixture.ts";

const photo = Buffer.alloc(2 * 1024 * 1024 + 57, 71);
const audio = Buffer.alloc(24689, 80);

async function seeded(t: TestContext) {
  const { mac, relay, config, startRelay, cleanup, owner } = fixture(t);
  const server = await startRelay();
  owner.url = config.url = server.url;
  const host = join(mac, "collection.media");
  writeFileSync(join(host, "background.bin"), photo);
  writeFileSync(join(host, "turn.mp3"), audio);
  writeFileSync(join(host, "empty.txt"), "");
  const invite = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", token: invite.token });
  const objects = join(relay, "objects");
  const sound = join(
    objects,
    readdirSync(objects).find((id) => statSync(join(objects, id)).size === audio.length + 28)!,
  );
  const target = join(relay, "..", "receiver");
  const directory = join(target, "collection.media");
  const path = (name: string) => join(directory, name);
  const installed = () => JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8"));
  function open(source = false) {
    const media = openOrbitMedia(source ? host : directory, source ? config : installed());
    cleanup.push(() => media.close());
    return media;
  }
  async function pair() {
    assert.equal(await joinReplica(invite, target), 2);
    assert.deepEqual(readdirSync(directory), ["empty.txt"]);
    assert(!readFileSync(join(target, "orbit-media", "seed.json")).includes(installed().seedKey));
  }
  return { host, open, pair, target, path, installed, sound, objects, server, startRelay, cleanup };
}

test("missing media never gates first study, becomes a deletion or hides another file behind a broken download", async (t) => {
  const { pair, sound, open, target, path, installed } = await seeded(t);
  const sealed = readFileSync(sound);
  writeFileSync(sound, Buffer.alloc(sealed.length));
  await pair();
  using db = openCollection(join(target, "collection.anki2"));
  const client = replica(db, installed());
  grade(db, "easy");
  assert.equal((await client.step(false, AbortSignal.timeout(5000))).pending, 0);
  const receiver = open();
  assert.deepEqual((await receiver.pending()).packets, []);
  receiver.prioritize(["[sound:turn.mp3]"]);
  await assert.rejects(receiver.step(true), /Corrupt initial/);
  assert(!existsSync(path("turn.mp3")));
  assert.equal((await receiver.status()).seedRemaining, 2);
  for (let i = 0; i < 3; i++) await receiver.step(false);
  assert.deepEqual(readFileSync(path("background.bin")), photo);
  writeFileSync(sound, sealed);
  const page = await receiver.step(false);
  assert.deepEqual(page.keys, ["media", "media:turn.mp3"]);
  assert.deepEqual(readFileSync(path("turn.mp3")), audio);
  assert.equal(page.more, false);
  assert.deepEqual(await receiver.status(), { cursor: 0, pending: 0, conflicts: 0, receiving: 0 });
});

test("a new turn interrupts a partial seed transfer and restart resumes at its authenticated prefix", async (t) => {
  const { pair, open, objects, path, target } = await seeded(t);
  await pair();
  const receiver = open();
  const first = await receiver.step(true);
  assert.equal(first.seedRemaining, 2);
  assert.equal(first.changed, false);
  assert(first.more && !existsSync(path("background.bin")));
  const journal = join(target, "orbit-media");
  const part = readdirSync(journal).find((name) => name.endsWith(".part"));
  assert(part);
  assert.equal(statSync(join(journal, part)).size, 1024 * 1024);
  // Simulate a crash after a file write but before the SQLite checkpoint.
  writeFileSync(join(journal, part), "uncommitted", { flag: "a" });
  receiver.prioritize(["[sound:turn.mp3]"]);
  const next = await receiver.step(false);
  assert.equal(next.cursor, 0);
  assert.equal(next.seedRemaining, 1);
  assert.deepEqual(next.keys, ["media", "media:turn.mp3"]);
  assert.deepEqual(readFileSync(path("turn.mp3")), audio);
  receiver.close();
  const resumed = open();
  const before = readdirSync(objects).length;
  const mid = await resumed.step(false);
  assert.equal(mid.changed, false);
  assert.equal(statSync(join(journal, part)).size, 2 * 1024 * 1024);
  const last = await resumed.step(false);
  assert.deepEqual(last.keys, ["media", "media:background.bin"]);
  assert.equal(last.pending, 0);
  assert.equal(last.more, false);
  assert.equal(readdirSync(objects).length, before);
  assert.deepEqual(readFileSync(path("background.bin")), photo);
  assert.deepEqual((await resumed.pending()).packets, []);
});

test("ordered edits and tombstones supersede initial files, including a partially fetched object", async (t) => {
  const { pair, open, host, path, target } = await seeded(t);
  await pair();
  const receiver = open();
  await receiver.step(false);
  const sender = open(true);
  unlinkSync(join(host, "turn.mp3"));
  writeFileSync(join(host, "background.bin"), "replacement");
  await sender.step(false);
  const result = await receiver.step(false);
  assert.equal(result.cursor, 2);
  assert.equal(result.conflicts, 0);
  assert.equal(result.pending, 0);
  // The replacement supersedes the live download. Only the deleted
  // recording remains queued, and its bytes are for private history.
  assert.equal(result.seedRemaining, 1);
  assert.equal(result.more, true);
  assert.deepEqual((await receiver.conflicts(null, "turn.mp3")).entries, []);
  assert.equal((await receiver.step(false)).seedRemaining, undefined);
  const history = await receiver.conflicts(null, "turn.mp3");
  assert.equal(history.entries[0].previous, digest(audio));
  assert.equal(history.entries[0].incoming, null);
  assert.deepEqual((await receiver.conflicts(null)).entries, []);
  assert(!existsSync(path("turn.mp3")));
  assert.equal(readFileSync(path("background.bin"), "utf8"), "replacement");
  assert(!readdirSync(join(target, "orbit-media")).some((f) => f.endsWith(".part")));
});

test("an offline attachment added before restore survives the initial download", async (t) => {
  const { pair, open, host, path } = await seeded(t);
  await pair();
  const receiver = open();
  writeFileSync(path("turn.mp3"), "mine");
  receiver.prioritize(["[sound:turn.mp3]"]);
  const page = await receiver.step(false);
  assert.equal(page.cursor, 1);
  assert.equal(page.seedRemaining, 1);
  const sender = open(true);
  await sender.step(false);
  assert.equal(readFileSync(join(host, "turn.mp3"), "utf8"), "mine");
  assert.equal(readFileSync(path("turn.mp3"), "utf8"), "mine");
});

test(
  "React shows the remaining files offline and preserves search focus as the queue drains",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { server, startRelay, target, pair, path, cleanup } = await seeded(t);
    await pair();
    await server.close();
    const engine = startWorkspaceEngine({
      databasePath: join(target, "collection.anki2"),
      profile: "Replica",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(7000);
    // Hold the chart until search has focus. A document-wide view
    // transition can pause React's input handling between the browser
    // inserting a character and the new chart committing. Observe the
    // transition itself so this regression doesn't need lucky timing.
    let releaseReport!: () => void;
    const report = new Promise<void>((resolve) => {
      releaseReport = resolve;
    });
    cleanup.push(releaseReport);
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "statistics") await report;
      await route.continue();
    });
    await page.goto(api.url);
    await page.getByText(/Download paused · 2 attachments left/).waitFor();
    assert(!existsSync(path("background.bin")));
    const input = page.getByRole("searchbox", { name: "Find deck" });
    // Type into the live React input and verify it before reconnecting.
    // That distinguishes a missed keystroke during initial focus from
    // a field being cleared or replaced as attachments finish.
    await input.focus();
    await input.pressSequentially("De");
    await page.getByLabel("Loading study activity").waitFor();
    const transitions = await page.evaluateHandle(() => {
      let count = 0;
      document.startViewTransition = new Proxy(document.startViewTransition, {
        apply(start, target, args) {
          count++;
          return Reflect.apply(start, target, args);
        },
      });
      return () => count;
    });
    releaseReport();
    await page.getByRole("region", { name: "Study overview" }).waitFor();
    assert.equal(await transitions.evaluate((read) => read()), 0, "chart interrupted deck search");
    await page.keyboard.press("f");
    assert.equal(await input.inputValue(), "Def", "search text before reconnect");
    assert(await input.evaluate((node) => node === document.activeElement));
    await startRelay(Number(new URL(server.url).port));
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.getByText(/attachments? left to download/).waitFor({ state: "hidden" });
    assert.deepEqual(readFileSync(path("background.bin")), photo);
    assert.deepEqual(readFileSync(path("turn.mp3")), audio);
    assert.equal(await input.inputValue(), "Def");
    assert(await input.evaluate((node) => node === document.activeElement));
    assert.deepEqual(errors, []);
  },
);

test("a missing initial file prefix restarts that file without losing another completed attachment", async (t) => {
  const { pair, open, path, target } = await seeded(t);
  await pair();
  const receiver = open();
  receiver.prioritize(["[sound:turn.mp3]"]);
  assert.equal((await receiver.step(false)).seedRemaining, 1);
  await receiver.step(false);
  const folder = join(target, "orbit-media");
  const part = readdirSync(folder).find((n) => n.endsWith(".part"));
  assert(part);
  unlinkSync(join(folder, part));
  await assert.rejects(receiver.step(false), /Missing initial media prefix/);
  assert(!existsSync(path("background.bin")));
  receiver.close();
  const restarted = open();
  for (let i = 0; i < 3; i++) await restarted.step(false);
  assert.deepEqual(readFileSync(path("turn.mp3")), audio);
  assert.deepEqual(readFileSync(path("background.bin")), photo);
  assert.deepEqual(await restarted.status(), { cursor: 0, conflicts: 0, pending: 0, receiving: 0 });
});

test("a deleted seed resumes privately after restart and never replaces newer working bytes", async (t) => {
  const { pair, open, host, path, target, installed } = await seeded(t);
  await pair();
  const name = "background.bin";
  const receiver = open();
  await receiver.step(false);
  const sender = open(true);
  unlinkSync(join(host, name));
  await sender.step(false);
  const deletion = await receiver.step(false);
  assert.equal(deletion.cursor, 1);
  assert.equal(deletion.seedRemaining, 2);
  assert(!existsSync(path(name)));
  receiver.close();

  // Even a review hint for the old name must yield to a live file.
  const resumed = open();
  resumed.prioritize(['<img src="background.bin">']);
  assert.equal((await resumed.step(false)).seedRemaining, 1);
  assert.deepEqual(readFileSync(path("turn.mp3")), audio);
  assert(!existsSync(path(name)));
  writeFileSync(path(name), "new image");
  await resumed.step(false);
  assert.equal((await resumed.step(false)).seedRemaining, 1);
  assert.deepEqual((await resumed.conflicts(null, name)).entries, []);
  // Only two chunks remain after the committed prefix. A fresh download
  // would still be incomplete here.
  const last = await resumed.step(false);
  assert.equal(last.seedRemaining, undefined);
  assert.equal(last.pending, 0);
  assert.equal(last.conflicts, 0);
  assert.equal(readFileSync(path(name), "utf8"), "new image");
  const choice = { cursor: 1, name, digest: digest(photo) };
  const journal = openMediaJournal(join(target, "collection.media"), installed().key);
  const copy = await journal<{ name: string }>("recoverConflict", choice);
  assert.deepEqual(readFileSync(path(copy.name)), photo);
  assert.equal(readFileSync(path(name), "utf8"), "new image");
});

test("a broken live download cannot starve recovery and damaged archive bytes stay out of history", async (t) => {
  const { pair, host, open, sound, path, target } = await seeded(t);
  await pair();
  const name = "background.bin";
  const receiver = open();
  await receiver.step(false);
  const sender = open(true);
  unlinkSync(join(host, name));
  await sender.step(false);
  await receiver.step(false);
  const sealed = readFileSync(sound);
  writeFileSync(sound, Buffer.alloc(sealed.length));
  await assert.rejects(receiver.step(false), /Corrupt initial/);

  // Lose the first private chunk across a restart. Failure should rewind
  // this checkpoint only, leaving the ordered deletion acknowledged.
  const folder = join(target, "orbit-media");
  const part = readdirSync(folder).find((n) => n.endsWith(".part"));
  assert(part);
  unlinkSync(join(folder, part));
  await assert.rejects(receiver.step(false), /Missing initial media prefix/);
  assert.deepEqual((await receiver.conflicts(null, name)).entries, []);
  assert.equal((await receiver.status()).cursor, 1);
  receiver.close();
  const resumed = open();
  writeFileSync(sound, sealed);
  for (let i = 0; i < 4; i++) await resumed.step(false);
  assert.deepEqual(readFileSync(path("turn.mp3")), audio);
  assert(!existsSync(path(name)));
  assert.equal((await resumed.conflicts(null, name)).entries[0].previous, digest(photo));
  assert.equal((await resumed.status()).seedRemaining, undefined);
});
