import { createRelayAdapter } from "../../../packages/sync-client/src/index.ts";
import { importDeck, imported, staged } from "./import-fixture.ts";
import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { devices } from "../devices.ts";
import { joinReplica } from "../join.ts";
import { publishOriginal } from "./snapshot-fixture.ts";
import { snapshot } from "../snapshot.ts";
import { fixture, grade, startRelay } from "./fixture.ts";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const signal = () => AbortSignal.timeout(5000);
async function setup(t: TestContext) {
  const group = fixture(t);
  const { mac, relay, config } = group;
  const root = dirname(relay);
  const earlier = join(root, "earlier");
  cpSync(relay, earlier, { recursive: true });
  config.url = (await group.startRelay()).url;
  writeFileSync(join(mac, "collection.media", "sun.png"), "star");
  const { objects, target } = await publishOriginal(group);
  async function invite(id: string) {
    const file = join(root, "desktop.orbit");
    await devices(root, "invite", file, id);
    return read(file);
  }
  return { ...group, root, objects, target, earlier, invite };
}

test("new desktop starts at a confirmed grade despite a lost reply and keeps later edits separate", async (t) => {
  const { root, objects, mac, connect, target, invite, relay } = await setup(t);
  const writer = connect(mac);
  grade(writer.db, "good");
  // Send the grade but never apply the returned page. The desktop still
  // has its provisional entry when the independent builder replays it.
  assert.equal((await writer.exchange(signal())).head, 1);
  const [[card]] = writer.db.query("SELECT id FROM cards ORDER BY id");
  writer.db.invoke("SetFlag", { cardIds: [card], flag: 4 });
  const pending = writer.pending();
  assert.equal(pending.packets.length, 2);
  const result = await snapshot(root, objects);
  assert.equal(result.cursor, 1);
  assert.deepEqual(writer.pending(), pending);
  assert(readdirSync(objects).every((name) => /^[a-f0-9]{64}$/.test(name)));
  cpSync(objects, join(relay, "objects"), { recursive: true });
  const link = await invite(result.manifest);
  // The suffix arrives after publication but before the other device
  // opens the snapshot. Retrying the grade must not schedule it twice.
  await writer.step(false, signal());
  assert.equal(writer.pending().cursor, 2);
  // A bad parent digest must fail before any database is visible. The
  // same claim and cache can still complete with the original invitation.
  await assert.rejects(
    joinReplica({ ...link, base: "0".repeat(64) }, target),
    /Invalid snapshot manifest/,
  );
  assert.equal(existsSync(target), false);
  await joinReplica(link, target);
  const peer = connect(target, undefined, read(join(target, "orbit-sync.json")).token);
  assert.equal(peer.pending().cursor, 1);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
  assert.deepEqual(peer.db.query("SELECT flags FROM cards WHERE id=" + card), [[0]]);
  assert.equal(readFileSync(join(target, "collection.media", "sun.png"), "utf8"), "star");
  await peer.step(false, signal());
  assert.deepEqual(peer.pending(), writer.pending());
  assert.deepEqual(peer.db.query("SELECT flags FROM cards WHERE id=" + card), [[4]]);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
});

test("a different relay prefix at the same cursor cannot publish a staged join", async (t) => {
  const { root, objects, mac, phone, connect, target, earlier, config, cleanup } = await setup(t);
  const author = connect(mac);
  grade(author.db, "good");
  await author.step(false, signal());
  const result = await snapshot(root, objects);
  const other = await startRelay(cleanup, earlier);
  config.url = other.url;
  const fork = connect(phone);
  grade(fork.db, "easy");
  await fork.step(false, signal());
  assert.equal(fork.pending().cursor, result.cursor);
  cpSync(objects, join(earlier, "objects"), { recursive: true });
  cpSync(join(root, "relay", "objects"), join(earlier, "objects"), { recursive: true });
  const link = {
    version: 1 as const,
    ...config,
    base: read(join(root, "owner.json")).seed.manifest,
    manifest: result.manifest,
    secret: read(join(root, "owner.json")).seed.secret,
  };
  await assert.rejects(joinReplica(link, target), /different sync history/);
  assert.equal(existsSync(target), false);
  assert.deepEqual(fork.db.query("SELECT ease FROM revlog"), [[4]]);
});

test("a snapshot between import fragments preserves staging until the final decision", async (t) => {
  const { mac, connect, config, root, objects, invite, target, relay } = await setup(t);
  const writer = connect(mac);
  importDeck(writer.db, mac, 24);
  const firstOnly = createRelayAdapter({
    url: config.url,
    token: config.token,
    store: {
      pending: () => writer.pending(1),
      status: writer.status,
      apply: writer.applyCooperatively,
    },
  });
  const page = await firstOnly.exchange(signal());
  assert.equal(page.head, 1);
  assert.equal(page.changes[0].verdict, "staged");
  const result = await snapshot(root, objects);
  cpSync(objects, join(relay, "objects"), { recursive: true });
  await joinReplica(await invite(result.manifest), target);
  const peer = connect(target, undefined, read(join(target, "orbit-sync.json")).token);
  assert.equal(imported(peer.db), 0);
  assert.equal(staged(peer.db), 1);
  for (let i = 0; i < 20 && writer.status().pending; i++) await writer.step(false, signal());
  assert.equal(writer.status().pending, 0);
  for (let i = 0; i < 20 && peer.status().cursor < writer.status().cursor; i++)
    await peer.step(false, signal());
  assert.equal(imported(peer.db), 24);
  assert.equal(staged(peer.db), 0);
  assert.deepEqual(peer.pending(), writer.pending());
});
