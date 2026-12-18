import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { approveExpiration } from "../authorize-expiration.ts";
import { devices } from "../devices.ts";
import { manage, verifier } from "../pairing/grants.ts";
import { joinReplica } from "../join.ts";
import { snapshot } from "../snapshot.ts";
import { fixture, grade, startRelay } from "./fixture.ts";
import { publishOriginal } from "./snapshot-fixture.ts";
import { run } from "./relay-command.ts";
import { signal, step } from "./deck-fixture.ts";
import { importDeck, imported } from "./import-fixture.ts";
import { mediaJobs } from "../../../packages/collection/src/native/orbit-media-jobs.ts";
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
  const authorization = join(root, "expiration");
  await approveExpiration(root, proof, authorization);
  await run("--restore-packed", backup, fresh, "--expire-through", authorization);
  const restored = await startRelay(cleanup, fresh, Number(new URL(config.url).port));
  await devices(root, "resume", owner.device);
  const file = join(root, "fresh.orbit");
  await devices(root, "invite", file, prefix.manifest);
  const recover = () => joinReplica(read(file), target, signal(), { recoverFrom: mac });
  const recovered = () => connect(target, undefined, read(join(target, "orbit-sync.json")).token);
  return {
    ...group,
    writer,
    recover,
    recovered,
    target,
    root,
    fresh,
    receipt: prefix.retention,
    restored,
    manifest: prefix.manifest,
  };
}

test("a second restore carries revocations across history expiration", async (t) => {
  const { root, fresh, restored, manifest, config, owner, phoneConfig, phone, connect, cleanup } =
    await setup(t);
  const offline = connect(phone);
  grade(offline.db, "good");
  const pending = offline.pending();
  const id = verifier(phoneConfig.token).slice(0, 16);
  await manage(owner, { action: "revoke", id });
  await restored.close();

  // Only the later registry knows the phone was lost. Recover the data
  // from the original backup, keeping the newer access decision.
  const target = join(root, "replacement");
  await run(
    "--restore-packed",
    join(root, "backup"),
    target,
    "--expire-through",
    join(root, "expiration"),
    "--revocations-from",
    fresh,
  );
  await startRelay(cleanup, target, Number(new URL(config.url).port));
  await assert.rejects(manage(owner, { action: "resume", id }), /409/);
  assert.equal((await step(offline)).accessDenied, true);
  assert.deepEqual(offline.pending(), pending);

  // Request the same real object with both credentials. A missing
  // snapshot would make an unsuccessful download a misleading pass.
  const download = (token: string) =>
    fetch(new URL("/v1/objects/" + manifest, config.url), {
      headers: { Authorization: "Bearer " + token },
      signal: signal(),
    });
  await devices(root, "resume", owner.device);
  assert.equal((await download(phoneConfig.token)).status, 401);
  const trusted = await download(config.token);
  assert.equal(trusted.status, 200);
  assert.deepEqual(
    Buffer.from(await trusted.arrayBuffer()),
    readFileSync(join(target, "objects", manifest)),
  );
});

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

async function activePeer(root: string, connect: ReturnType<typeof fixture>["connect"]) {
  const peerDir = join(root, "active");
  const inviteFile = join(root, "active.orbit");
  await devices(root, "invite", inviteFile, read(join(root, "fresh.orbit")).manifest);
  await joinReplica(read(inviteFile), peerDir);
  const peerConfig = read(join(peerDir, "orbit-sync.json"));
  const peer = connect(peerDir, undefined, peerConfig.token);
  return { peerDir, peerConfig, peer };
}

for (const legacy of [true, false]) {
  const version = legacy ? "old" : "current";
  test(`recovery sends a saved recording from the ${version} attachment queue to a new peer`, async (t) => {
    const { mac, root, target, connect, writer, recover, recovered } = await setup(t);
    const { db } = writer;
    const bytes = Buffer.from("recorded while offline");
    const name = "offline.wav";
    writeFileSync(join(db.mediaDirectory, name), bytes);
    const [[nid]] = db.query("SELECT min(id) FROM notes");
    const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[0] = "Listen [sound:offline.wav]";
    db.invoke("UpdateNotes", { notes: [note] });
    const job = "SELECT id,name,hash,size,pack,offset FROM orbit_media_jobs";
    const saved = db.query(job);
    assert.equal(saved.length, 1);
    // Close before the media worker starts. A newer app may have to
    // recover directly from a profile last opened before queue timestamps.
    const queuedAt = "SELECT queued_at FROM orbit_media_jobs";
    const timestamp = legacy ? [[null]] : db.query(queuedAt);
    if (legacy) {
      db.query("ALTER TABLE orbit_media_jobs DROP COLUMN queued_at");
      db.query("ALTER TABLE orbit_outbox DROP COLUMN queued_at");
    }
    db.close();
    const original = readFileSync(join(mac, "collection.anki2"));
    await recover();
    assert.deepEqual(readFileSync(join(mac, "collection.anki2")), original);
    const next = recovered();
    assert.deepEqual(next.db.query(job), saved);
    assert.deepEqual(next.db.query(queuedAt), timestamp);

    const { peer, peerConfig } = await activePeer(root, connect);
    await step(peer);
    assert.equal(
      peer.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields[0],
      note.fields[0],
    );
    const sender = openOrbitMedia(
      next.db.mediaDirectory,
      read(join(target, "orbit-sync.json")),
      mediaJobs(next.db, async (work) => work()),
    );
    const receiver = openOrbitMedia(peer.db.mediaDirectory, peerConfig);
    try {
      for (const media of [sender, receiver]) {
        for (let i = 0; i < 10; i++) if (!(await media.step(false)).more) break;
      }
      assert.deepEqual(next.db.query(job), []);
      assert.deepEqual(readFileSync(join(peer.db.mediaDirectory, name)), bytes);
    } finally {
      await sender.close();
      await receiver.close();
    }
  });
}

test("the relay decides a competing grade while recovery resumes a partial attachment upload", async (t) => {
  const { mac, root, target, config, connect, writer, recover, recovered } = await setup(t);
  grade(writer.db, "good");
  const [, competing] = writer.pending().packets;
  writer.db.close();

  // Another device completed this turn before the returning desktop.
  const { peerDir, peerConfig, peer } = await activePeer(root, connect);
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

test("an owner can publish the next snapshot without the archived prefix", async (t) => {
  const { writer, recover, root, fresh, receipt, connect } = await setup(t);
  writer.db.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
  writer.db.close();
  await recover();
  const output = join(root, "next-objects");
  const forged = receipt.replace("retention/v1\n1", "retention/v1\n2");
  assert.notEqual(forged, receipt);
  await assert.rejects(snapshot(root, output, signal(), forged), /unmodified retention receipt/);
  assert.equal(existsSync(output), false);
  const next = await snapshot(root, output, signal(), receipt);
  assert.equal(next.cursor, 2);
  assert(next.retention);
  cpSync(output, join(fresh, "objects"), { recursive: true });

  // A third generation can itself use this receipt. A new device still
  // needs only a normal invitation, without either of the owner's proofs.
  const third = join(root, "third-objects");
  const secondProof = join(root, "second-proof"),
    thirdProof = join(root, "third-proof");
  writeFileSync(secondProof, next.retention);
  const stdout = execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL("../snapshot.ts", import.meta.url)),
      root,
      third,
      thirdProof,
      "--from-receipt",
      secondProof,
    ],
    { encoding: "utf8", timeout: 15000 },
  );
  const newest = readFileSync(thirdProof, "utf8").split("\n")[4];
  assert(stdout.includes("Snapshot manifest " + newest));
  cpSync(third, join(fresh, "objects"), { recursive: true });
  const file = join(root, "newest.orbit"),
    profile = join(root, "newest");
  await devices(root, "invite", file, newest);
  await joinReplica(read(file), profile, signal());
  const peer = connect(profile, undefined, read(join(profile, "orbit-sync.json")).token);
  assert.deepEqual(peer.status(), { cursor: 2, pending: 0, conflicts: 0 });
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE id=1"), [["Astronomy"]]);
});

test("expiration requires distinct permission and stops stale writes before accepting any packet", async (t) => {
  const { root, fresh, writer, config, recover, recovered } = await setup(t);
  const backup = join(root, "backup");
  const denied = join(root, "denied");
  await assert.rejects(
    run("--restore-packed", backup, denied, "--expire-through", join(root, "receipt")),
    /does not authorize/,
  );
  assert.equal(existsSync(join(denied, "access.sqlite")), false);
  grade(writer.db, "good");
  const response = await fetch(config.url, {
    method: "POST",
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
    body: JSON.stringify({ ...writer.pending(), protocol: 6, wait: false }),
  });
  assert.equal(response.status, 412);
  assert.equal(writer.status().pending, 2);
  writer.db.close();
  {
    using db = new DatabaseSync(join(fresh, "stream.sqlite"), { readOnly: true });
    assert.equal(db.prepare("SELECT max(cursor) AS head FROM changes").get()?.head, 1);
  }
  await recover();
  assert.deepEqual(recovered().status(), { cursor: 2, pending: 0, conflicts: 0 });
  const saved = join(root, "saved");
  await run("--backup", fresh, saved);
  await run("--restore-packed", saved, join(root, "again"));
  await run("--verify", backup);
});
