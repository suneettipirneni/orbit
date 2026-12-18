import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { certificate, generation } from "../pairing/membership.ts";
import { fixture, startRelay } from "./fixture.ts";
import { run } from "./relay-command.ts";

const poll = { cursor: 0, packets: [], protocol: 2, wait: false };
function send(url: string, path: string, token: string, body?: object) {
  return fetch(new URL(path, url), {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
}

test("owner signatures cover the enrollment, role, verifier and invitation delegation key", async (t) => {
  const { owner, startRelay: serve, relay } = fixture(t);
  const { url } = await serve();
  owner.url = url;
  const token = credential();
  const signed = certificate(owner.signingSeed!, "invite", token);
  const other = certificate(credential(), "invite", token);
  for (const proof of [
    { verifier: signed.verifier },
    other,
    { ...signed, delegate: credential() },
    { ...signed, verifier: credential() },
    { ...signed, signature: "00".repeat(64) },
    { ...signed, signature: certificate(owner.signingSeed!, "device", token).signature },
  ]) {
    assert.equal(
      (await send(url, "/v1/sessions", owner.token, { action: "invite", ...proof })).status,
      401,
    );
  }
  // A rejected proof rolls back the grant as well. The valid request for
  // this exact invitation can still succeed without changing credentials.
  await manage(owner, { action: "invite", token });
  const child = credential();
  const claim = { client: "ios", verifier: verifier(child) };
  assert.equal((await send(url, "/v1/pair", token, claim)).status, 204);
  assert.equal((await send(url, "/v1/changes", child, poll)).status, 200);
  using db = new DatabaseSync(join(relay, "access.sqlite"));
  const records = JSON.stringify(db.prepare("SELECT * FROM certificates").all());
  for (const secret of [token, child, owner.signingSeed!, owner.token])
    assert(!records.includes(secret));
  // Detach the parent without removing the otherwise valid device row.
  db.prepare("UPDATE grants SET claimed=NULL WHERE verifier=?").run(verifier(token));
  assert.equal((await send(url, "/v1/changes", child, poll)).status, 401);
  db.prepare("UPDATE grants SET claimed=? WHERE verifier=?").run(verifier(child), verifier(token));
  db.prepare("UPDATE certificates SET signature='' WHERE verifier=?").run(verifier(token));
  assert.equal((await send(url, "/v1/pair", token, claim)).status, 401);
  assert.equal((await send(url, "/v1/media", child, poll)).status, 401);
});

test("an altered registry cannot authorize data, pairing or owner commands without matching certificates", async (t) => {
  const { owner, config, phoneConfig, relay, startRelay: serve } = fixture(t);
  const { url } = await serve();
  const invite = credential();
  await manage({ ...owner, url }, { action: "invite", token: invite });
  using db = new DatabaseSync(join(relay, "access.sqlite"));
  db.prepare(
    "UPDATE certificates SET signature=(SELECT signature FROM certificates WHERE verifier=?) WHERE verifier=?",
  ).run(verifier(phoneConfig.token), verifier(config.token));
  for (const path of ["/v1/changes", "/v1/media"])
    assert.equal((await send(url, path, config.token, poll)).status, 401);
  assert.equal((await send(url, "/v1/objects/" + "0".repeat(64), config.token)).status, 401);
  db.exec("DELETE FROM certificates");
  assert.equal(
    (await send(url, "/v1/pair", invite, { client: "desktop", verifier: verifier(credential()) }))
      .status,
    401,
  );
  assert.equal((await send(url, "/v1/sessions", owner.token, { action: "list" })).status, 401);
  assert.equal((await send(url, "/v1/service", owner.token)).status, 401);
  assert.equal(
    (await send(url, "/v1/service", owner.token, { paused: true, revision: 0 })).status,
    401,
  );
});

test("the host pin rejects an entire retired backup and unsigned registries before listening", async (t) => {
  const { owner, relay, cleanup } = fixture(t);
  const current = fixture(t);
  const key = generation(owner.signingSeed!);
  const root = dirname(relay);
  const command = await promisify(execFile)(process.execPath, [
    fileURLToPath(new URL("../devices.ts", import.meta.url)),
    root,
    "generation",
  ]);
  assert.equal(command.stdout.trim(), key);
  const host = await startRelay(cleanup, relay, 0, { membershipKey: key });
  await run("--backup", relay, join(root, "backup"));
  await host.close();
  const restored = join(root, "restored");
  await run("--restore", join(root, "backup"), restored);
  const newKey = generation(current.owner.signingSeed!);
  await assert.rejects(
    startRelay(cleanup, restored, 0, { membershipKey: newKey }),
    /failed to start/,
  );
  const old = await startRelay(cleanup, restored, 0, { membershipKey: key });
  assert.equal((await send(old.url, "/v1/service", owner.token)).status, 200);
  await old.close();
  // Simulate a pre-signature installation. An explicit pin must never
  // allow the compatibility path to bypass the configured generation.
  {
    using db = new DatabaseSync(join(restored, "access.sqlite"));
    db.exec("DROP TABLE certificates; DROP TABLE membership_root; PRAGMA user_version=0");
  }
  await assert.rejects(startRelay(cleanup, restored, 0, { membershipKey: key }), /failed to start/);
  const legacy = await startRelay(cleanup, restored);
  const unsigned = { ...owner, signingSeed: undefined, url: legacy.url };
  await manage(unsigned, { action: "invite", token: credential() });
});
