import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { request, type IncomingMessage } from "node:http";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { inspectService, setServicePaused } from "../service.ts";
import { fixture, grade } from "./fixture.ts";
import { step } from "./deck-fixture.ts";

function call(url: string, token: string, path: string, command?: object) {
  return fetch(new URL(path, url), {
    method: command ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: command ? JSON.stringify(command) : undefined,
    signal: AbortSignal.timeout(4000),
  });
}

test("owner pause fences both logs, object reads and pairing without losing a local grade", async (t) => {
  const { mac, phone, owner, config, phoneConfig, relay, startRelay, connect } = fixture(t);
  const server = await startRelay();
  const url = (owner.url = config.url = server.url);
  const invite = credential();
  await manage(owner, { action: "invite", verifier: verifier(invite) });
  const claim = { verifier: verifier(credential()), client: "ios" };
  const name = credential();
  mkdirSync(join(relay, "objects"));
  writeFileSync(join(relay, "objects", name), Buffer.alloc(32));
  const object = "/v1/objects/" + name;
  assert.equal((await call(url, config.token, object)).status, 200);
  for (const token of [invite, config.token]) {
    assert.equal((await call(url, token, "/v1/service")).status, 401);
    assert.equal(
      (await call(url, token, "/v1/service", { paused: true, revision: 0 })).status,
      401,
    );
  }
  const initial = await inspectService(owner);
  assert.equal(initial.paused, false);
  assert.equal(initial.collection.cursor, 0);
  assert.equal(initial.media.cursor, 0);
  assert(initial.collection.databaseBytes > 0 && initial.media.databaseBytes > 0);

  const poll = { cursor: 0, packets: [], wait: true };
  const idle = Promise.all([
    call(url, config.token, "/v1/changes", { ...poll, protocol: 2 }),
    call(url, config.token, "/v1/media", poll),
  ]);
  await delay(75);
  await setServicePaused(owner, true, initial.revision);
  assert.deepEqual(
    (await idle).map((r) => r.status),
    [503, 503],
  );
  assert.equal((await call(url, config.token, object)).status, 503);
  assert.equal((await call(url, invite, "/v1/pair", claim)).status, 503);
  assert.equal((await call(url, config.token, "/healthz")).status, 204);
  const paused = await inspectService(owner);
  assert.equal(paused.paused, true);
  const normal = await call(url, owner.token, "/v1/service");
  assert.deepEqual(await normal.json(), paused);
  const history = await call(url, owner.token, "/v1/service?history=1");
  const receipts = await history.json();
  assert.equal(receipts.collection.checkpoint, "0".repeat(64));
  assert.equal(receipts.media.checkpoint, "0".repeat(64));
  assert.equal((await call(url, config.token, "/v1/service?history=1")).status, 401);
  assert.equal(paused.revision, initial.revision + 1);
  await assert.rejects(setServicePaused(owner, false, initial.revision), /policy changed/);

  // Pause the service in the middle of ordinary use. The client can
  // still commit locally. A transient 503 must not retire either row.
  const writer = connect(mac);
  grade(writer.db, "easy");
  writer.db.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
  const saved = writer.pending();
  assert.equal(saved.packets.length, 2);
  await assert.rejects(step(writer), /503/);
  assert.deepEqual(writer.pending(), saved);
  writer.db.close();

  // Management stays available. A global resume must not restore a
  // credential revoked during maintenance or consume the unused invite.
  await manage(owner, { action: "revoke", id: verifier(phoneConfig.token).slice(0, 16) });
  await server.close();
  await startRelay(Number(new URL(url).port));
  assert.deepEqual(await inspectService(owner), paused);
  const reopened = connect(mac);
  await assert.rejects(step(reopened), /503/);
  assert.deepEqual(reopened.pending(), saved);
  await setServicePaused(owner, false, paused.revision);
  assert.equal((await call(url, invite, "/v1/pair", claim)).status, 204);
  assert.equal((await call(url, phoneConfig.token, object)).status, 401);
  assert.equal((await call(url, config.token, object)).status, 200);
  await step(reopened);
  assert.deepEqual(reopened.status(), { cursor: 2, pending: 0, conflicts: 0 });
  const peer = connect(phone, undefined, config.token);
  await step(peer);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE id=1"), [["Astronomy"]]);
  const report = await call(url, owner.token, "/v1/service");
  assert.equal(report.headers.get("cache-control"), "no-store");
  const summary = await inspectService(owner);
  assert.equal(summary.collection.cursor, 2);
  assert.equal(summary.media.cursor, 0);
  assert.equal(summary.paused, false);
  assert.deepEqual(await report.json(), summary);
});

test("a body admitted before the pause must check permission again at commit", async (t) => {
  const { owner, config, relay, startRelay } = fixture(t);
  const url = (owner.url = (await startRelay()).url);
  // Observe actual authentication via the normal activity timestamp.
  // Waiting a fixed number of milliseconds could let a test pass without
  // ever reaching the vulnerable interval between admission and commit.
  using db = new DatabaseSync(join(relay, "access.sqlite"));
  const key = verifier(config.token);
  db.prepare("UPDATE grants SET seen=unixepoch()-120 WHERE verifier=?").run(key);
  const seen = db.prepare("SELECT unixepoch()-seen<60 AS active FROM grants WHERE verifier=?");
  const upload = request(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(5000),
  });
  t.after(() => {
    upload.destroy();
  });
  const reply = once(upload, "response");
  upload.write('{"cursor":0,');
  for (let n = 0; n < 100 && !seen.get(key)?.active; n++) await delay(10);
  assert.equal(seen.get(key)?.active, 1);
  await setServicePaused(owner, true, 0);
  upload.end('"packets":[],"protocol":2,"wait":false}');
  const [response] = (await reply) as [IncomingMessage];
  response.resume();
  assert.equal(response.statusCode, 503);
});

test("operator CLI emits only counters and requires the observed revision", async (t) => {
  const { relay, owner, startRelay } = fixture(t);
  owner.url = (await startRelay()).url;
  const root = dirname(relay);
  writeFileSync(join(root, "owner.json"), JSON.stringify(owner));
  const path = fileURLToPath(new URL("../service.ts", import.meta.url));
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [path, root, ...args]);
  const before = await run("status");
  assert.deepEqual(JSON.parse(before.stdout), await inspectService(owner));
  await run("pause", "0");
  await assert.rejects(run("resume", "0"), /policy changed/);
  await assert.rejects(run("resume"), /Usage/);
  await run("resume", "1");
  assert.equal((await inspectService(owner)).revision, 2);
  await setServicePaused(owner, true, 2);
  await assert.rejects(run("resume", "1"), /policy changed/);
  assert.equal((await inspectService(owner)).paused, true);
});
