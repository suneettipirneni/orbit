import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { devices } from "../devices.ts";
import { joinReplica } from "../join.ts";
import { snapshot } from "../snapshot.ts";
import { fixture, grade, startRelay } from "./fixture.ts";
import { publishOriginal } from "./snapshot-fixture.ts";
import { run } from "./relay-command.ts";
import { signal, step } from "./deck-fixture.ts";
import { importDeck, imported } from "./import-fixture.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));

async function setup(t: TestContext, confirmedFirst = false) {
  const group = fixture(t);
  const { mac, relay, config, connect, owner, cleanup } = group;
  const host = await group.startRelay();
  config.url = host.url;
  const { root, objects, target } = await publishOriginal(group);
  const media = openOrbitMedia(join(mac, "collection.media"), config);
  await media.step(false);
  await media.close();
  const writer = connect(mac);
  if (confirmedFirst) {
    writer.db.invoke("RenameDeck", { deckId: 1, newName: "Space" });
    await step(writer);
  }
  grade(writer.db, "easy");
  // Commit at the relay, then discard its reply. The source still has
  // this answer in front of the later, entirely offline work.
  assert.equal((await writer.exchange(signal())).head, confirmedFirst ? 2 : 1);
  const prefix = await snapshot(root, objects);
  cpSync(objects, join(relay, "objects"), { recursive: true });
  const proof = join(root, "receipt");
  assert(prefix.retention);
  writeFileSync(proof, prefix.retention);
  const backup = join(root, "backup"),
    fresh = join(root, "restored");
  await run("--backup", relay, backup);
  await host.close();
  await run("--restore-packed", backup, fresh, "--retain-from", proof);
  // Quarantine the only copy of the historical packets in this isolated
  // relay. Any attempt to replay from position zero now fails.
  {
    using db = new DatabaseSync(join(fresh, "stream.sqlite"), { readOnly: true });
    const block = String(db.prepare("SELECT block FROM archive_index WHERE cursor=1").get()?.block);
    renameSync(join(fresh, "objects", block), join(root, "quarantine"));
  }
  await startRelay(cleanup, fresh, Number(new URL(config.url).port));
  await devices(root, "resume", owner.device);
  const file = join(root, "fresh.orbit");
  await devices(root, "invite", file, prefix.manifest);
  const recover = () => joinReplica(read(file), target, signal(), { recoverFrom: mac });
  const recovered = () => connect(target, undefined, read(join(target, "orbit-sync.json")).token);
  return { ...group, writer, recover, recovered, target, root };
}

test("snapshot recovery keeps the lost reply, offline review, deck and unscanned media", async (t) => {
  const { writer, mac, target, recover, recovered } = await setup(t);
  grade(writer.db, "easy");
  writer.db.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
  const queue = writer.pending();
  assert.equal(queue.packets.length, 3);
  writer.db.close();
  writeFileSync(join(mac, "collection.media", "local.png"), "my pending image");
  const original = readFileSync(join(mac, "collection.anki2"));
  await recover();
  assert.deepEqual(readFileSync(join(mac, "collection.anki2")), original);
  assert.equal(
    readFileSync(join(target, "collection.media", "local.png"), "utf8"),
    "my pending image",
  );
  const next = recovered();
  assert.deepEqual(next.status(), { cursor: 3, pending: 0, conflicts: 0 });
  assert.deepEqual(next.db.query("SELECT ease FROM revlog"), [[4], [4]]);
  assert.deepEqual(next.db.query("SELECT name FROM decks WHERE id=1"), [["Astronomy"]]);
  for (const packet of queue.packets) assert.equal(next.uploadStatus(packet.id).state, "recorded");
  assert.equal((await step(next)).cursor, 3);
});

test("recovery sends a fragmented offline deck through the normal native encoder", async (t) => {
  const { writer, mac, recover, recovered } = await setup(t);
  importDeck(writer.db, mac, 24);
  writer.db.close();
  await recover();
  const peer = recovered();
  assert.equal(imported(peer.db), 24);
  assert(peer.status().cursor > 2);
  assert.equal(peer.status().pending, 0);
});

test("a different original history cannot publish a new profile", async (t) => {
  const { writer, mac, target, recover } = await setup(t);
  writer.db.close();
  {
    using db = new DatabaseSync(join(mac, "collection.anki2"));
    db.exec("UPDATE orbit_stream SET cursor=2");
  }
  await assert.rejects(recover, /different histories/);
  assert.equal(existsSync(target), false);
});

test("retry after recovery itself loses a grade reply reuses that decision", async (t) => {
  const { writer, mac, target, recover, recovered } = await setup(t);
  grade(writer.db, "easy");
  const [, pending] = writer.pending().packets;
  writer.db.close();
  writeFileSync(join(mac, "orbit-sync.paused"), "");
  const original = globalThis.fetch;
  const intercept = t.mock.method(
    globalThis,
    "fetch",
    async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const response = await original(input, init);
      if (typeof init?.body === "string" && init.body.includes(pending.id) && response.ok) {
        await response.arrayBuffer();
        throw Error("Lost grade acknowledgement.");
      }
      return response;
    },
  );
  await assert.rejects(recover(), /Lost grade acknowledgement/);
  assert.equal(existsSync(target), false);
  intercept.mock.restore();
  await recover();
  const next = recovered();
  assert.equal(next.status().cursor, 2);
  assert.deepEqual(next.db.query("SELECT ease FROM revlog"), [[4], [4]]);
  assert(existsSync(join(target, "orbit-sync.paused")));
});

test("a damaged checkpoint stops recovery without touching the original queue", async (t) => {
  const { writer, mac, target, recover } = await setup(t);
  writer.db.close();
  {
    using db = new DatabaseSync(join(mac, "collection.anki2"));
    db.exec("UPDATE orbit_checkpoint SET digest=randomblob(32)");
  }
  await assert.rejects(recover, /Damaged local sync checkpoint/);
  assert.equal(existsSync(target), false);
});

test("the relay decides a competing grade while recovery resumes a partial attachment upload", async (t) => {
  const { mac, root, target, config, connect, writer, recover, recovered } = await setup(t);
  grade(writer.db, "good");
  const [, competing] = writer.pending().packets;
  writer.db.close();

  // Another device completed this turn before the returning desktop.
  const peerDir = join(root, "active");
  const inviteFile = join(root, "active.orbit");
  await devices(root, "invite", inviteFile, read(join(root, "fresh.orbit")).manifest);
  await joinReplica(read(inviteFile), peerDir);
  const peerConfig = read(join(peerDir, "orbit-sync.json"));
  const peer = connect(peerDir, undefined, peerConfig.token);
  grade(peer.db, "easy");
  assert.equal((await step(peer)).cursor, 2);

  const bytes = Buffer.alloc(480000, 7);
  const file = "observatory.png";
  const source = join(mac, "collection.media");
  writeFileSync(join(source, file), bytes);
  const outgoing = openOrbitMedia(source, config);
  const partial = await outgoing.step(false);
  assert(partial.pending > 0 && partial.cursor > 0);
  const queued = await outgoing.pending();
  await outgoing.close();
  await recover();
  const next = recovered();
  assert.deepEqual(next.status(), { cursor: 3, pending: 0, conflicts: 1 });
  assert.equal(next.inspect(null).entries[0].id, competing.id);
  assert.deepEqual(next.db.query("SELECT ease FROM revlog"), [[4], [4]]);
  const sender = openOrbitMedia(
    join(target, "collection.media"),
    read(join(target, "orbit-sync.json")),
  );
  const receiver = openOrbitMedia(join(peerDir, "collection.media"), peerConfig);
  try {
    assert.deepEqual(await sender.pending(), queued);
    for (let i = 0; i < 10; i++) if (!(await sender.step(false)).more) break;
    for (let i = 0; i < 10; i++) if (!(await receiver.step(false)).more) break;
    assert.deepEqual(readFileSync(join(peerDir, "collection.media", file)), bytes);
  } finally {
    await sender.close();
    await receiver.close();
  }
});

test("a confirmed prefix survives recovery alongside a lost reply and a new answer", async (t) => {
  const { writer, recover, recovered } = await setup(t, true);
  grade(writer.db, "good");
  writer.db.close();
  await recover();
  const peer = recovered();
  assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog ORDER BY id"), [[4], [3]]);
  assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE id=1"), [["Space"]]);
});

test("a self-consistent receipt from a different prefix cannot authorize recovery", async (t) => {
  const { writer, mac, target, recover } = await setup(t, true);
  writer.db.close();
  {
    using db = new DatabaseSync(join(mac, "collection.anki2"));
    const id = "a".repeat(24);
    const digest = createHash("sha256").update(Buffer.alloc(32)).update(id).digest();
    db.prepare("UPDATE orbit_received SET id=? WHERE cursor=1").run(id);
    db.prepare("UPDATE orbit_checkpoint SET digest=?").run(digest);
  }
  await assert.rejects(recover, /different histories/);
  assert.equal(existsSync(target), false);
});
