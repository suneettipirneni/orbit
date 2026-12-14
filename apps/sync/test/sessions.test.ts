import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fixture, grade, startRelay } from "./fixture.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";

const poll = { cursor: 0, packets: [], protocol: 2, wait: false };
function post(url: string, token: string, body: object = poll, path = "/v1/changes") {
  return fetch(new URL(path, url), {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3000),
  });
}
function expire(root: string, token: string, days: number) {
  using db = new DatabaseSync(join(root, "access.sqlite"));
  assert.equal(
    db
      .prepare("UPDATE grants SET seen=unixepoch()-? WHERE verifier=?")
      .run(days * 86400, verifier(token)).changes,
    1,
  );
}

test("invitations are scoped, single use across competing claimants and retryable after a lost reply", async (t) => {
  const { owner, config, relay, startRelay } = fixture(t);
  owner.url = (await startRelay()).url;
  const token = credential();
  const id = verifier(token).slice(0, 16);
  const sessions = await manage(owner, { action: "invite", verifier: verifier(token) });
  assert(sessions.some((s) => s.id === id && s.status === "waiting"));
  assert.equal((await post(owner.url, owner.token)).status, 401);
  assert.equal((await post(owner.url, token)).status, 401);
  await assert.rejects(manage({ ...owner, token: config.token }, { action: "list" }), /401/);
  const claim = (device: string, client = "desktop") =>
    post(owner.url, token, { client, verifier: verifier(device) }, "/v1/pair");
  assert.equal((await claim(credential(), "owner")).status, 400);
  const keys = [credential(), credential()];
  const results = await Promise.all(keys.map((k) => claim(k)));
  assert.deepEqual(results.map((x) => x.status).sort(), [204, 409]);
  const winner = keys[results.findIndex((x) => x.ok)];
  assert.equal((await claim(winner)).status, 204);
  assert.equal((await post(owner.url, winner)).status, 200);
  const list = await manage(owner, { action: "list" });
  assert.equal(list.find((s) => s.invitation === id)?.id, verifier(winner).slice(0, 16));
  assert(!JSON.stringify(list).includes(verifier(winner)));
  await manage(owner, { action: "revoke", id });
  assert.equal((await claim(winner)).status, 401);
  assert.equal((await post(owner.url, winner)).status, 401);
  const unused = credential();
  await manage(owner, { action: "invite", verifier: verifier(unused) });
  expire(relay, unused, 2);
  assert.equal(
    (await post(owner.url, unused, { client: "ios", verifier: verifier(credential()) }, "/v1/pair"))
      .status,
    401,
  );
});

test("revocation wakes idle reads, fences both logs and seed access, and survives restart", async (t) => {
  const { owner, config, phoneConfig, startRelay } = fixture(t);
  const server = await startRelay();
  owner.url = server.url;
  const { token } = phoneConfig;
  const id = verifier(token).slice(0, 16);
  const idle = post(server.url, token, { ...poll, wait: true });
  await delay(75);
  await manage(owner, { action: "revoke", id });
  assert.equal((await idle).status, 401);
  await server.close();
  owner.url = (await startRelay()).url;
  assert.equal((await post(owner.url, token)).status, 401);
  assert.equal((await post(owner.url, token, {}, "/v1/media")).status, 401);
  assert.equal(
    (
      await fetch(new URL("/v1/objects/" + credential(), owner.url), {
        headers: { Authorization: "Bearer " + token },
      })
    ).status,
    401,
  );
  await assert.rejects(manage(owner, { action: "resume", id }), /409/);
  assert.equal((await post(owner.url, config.token)).status, 200);
});

test("a month offline keeps a grade and deck through restart, owner confirmation and ordered replay", async (t) => {
  const { owner, mac, phone, config, phoneConfig, startRelay, relay, connect } = fixture(t);
  owner.url = config.url = (await startRelay()).url;
  const a = connect(phone);
  grade(a.db, "easy");
  libraryCommands(a.db, "Phone").createDeck({ name: "Offline" });
  expire(relay, phoneConfig.token, 31);
  const signal = AbortSignal.timeout(5000);
  const denied = await a.step(false, signal);
  assert.equal(denied.accessDenied, true);
  assert.equal(denied.pending, 2);
  assert.equal(denied.cursor, 0);
  a.db.close();
  const id = verifier(phoneConfig.token).slice(0, 16);
  assert.equal(
    (await manage(owner, { action: "list" })).find((s) => s.id === id)?.status,
    "expired",
  );
  await manage(owner, { action: "resume", id });
  const b = connect(phone);
  assert.equal((await b.step(false, signal)).pending, 0);
  const desktop = connect(mac);
  assert.equal((await desktop.step(false, signal)).cursor, 2);
  assert.deepEqual(desktop.db.query("SELECT ease FROM revlog"), [[4]]);
  assert(
    libraryCommands(desktop.db, "Mac")
      .library()
      .decks.some((d) => d.name === "Offline"),
  );
});

test("revoke others requires an active session to keep and cancels outstanding invites", async (t) => {
  const { owner, config, phoneConfig, startRelay } = fixture(t);
  owner.url = (await startRelay()).url;
  const token = credential();
  await manage(owner, { action: "invite", verifier: verifier(token) });
  await assert.rejects(manage(owner, { action: "revokeOthers", id: "typo" }), /409/);
  assert.equal((await post(owner.url, phoneConfig.token)).status, 200);
  const list = await manage(owner, { action: "revokeOthers", id: owner.device });
  assert.deepEqual(
    list.filter((s) => s.status !== "revoked").map((s) => s.id),
    [owner.device],
  );
  assert.equal((await post(owner.url, config.token)).status, 200);
  assert.equal((await post(owner.url, phoneConfig.token)).status, 401);
});

test("a legacy token grants data access only", async (t) => {
  const { relay, cleanup } = fixture(t);
  const dir = join(relay, "legacy");
  mkdirSync(dir);
  const token = credential();
  writeFileSync(join(dir, "token"), token);
  const { url } = await startRelay(cleanup, dir);
  assert.equal((await post(url, token)).status, 200);
  assert.equal((await post(url, token, {}, "/v1/sessions")).status, 401);
  assert.equal((await post(url, token, {}, "/v1/pair")).status, 401);
});
