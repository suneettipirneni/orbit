// Data and permissions can have different recovery points. Simulate a
// healthy access registry surviving damage to the original collection.
// No grant created since the backup should appear on the replacement.
import assert from "node:assert/strict";
import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { fixture, grade, startRelay } from "./fixture.ts";
import { step } from "./deck-fixture.ts";
import { run } from "./relay-command.ts";

for (const mode of ["--restore", "--restore-packed"]) {
  test(
    mode + " preserves revocations made after the backup without importing access",
    async (t) => {
      const { relay, config, phoneConfig, owner, mac, phone, connect, cleanup } = fixture(t);
      const source = await startRelay(cleanup, relay);
      owner.url = config.url = source.url;
      const backup = join(relay, "..", "backup");
      const target = join(relay, "..", "target");
      const revoked = verifier(phoneConfig.token).slice(0, 16);
      const retained = verifier(config.token).slice(0, 16);
      const offline = connect(phone);
      grade(offline.db, "good");
      const pending = offline.pending();
      await run("--backup", relay, backup);
      await manage(owner, { action: "revoke", id: revoked });
      await manage(owner, { action: "invite", verifier: verifier(credential()) });
      await source.close();
      renameSync(join(relay, "stream.sqlite"), join(relay, "unavailable"));

      const report = await run(mode, backup, target, "--revocations-from", relay);
      assert.match(report.stdout, /Carried forward 1 additional device revocations/);
      await startRelay(cleanup, target, Number(new URL(config.url).port));
      const sessions = await manage(owner, { action: "list" });
      assert.equal(sessions.length, 2);
      assert.equal(sessions.find((s) => s.id === retained)?.status, "paused");
      assert.equal(sessions.find((s) => s.id === revoked)?.status, "revoked");
      await assert.rejects(manage(owner, { action: "resume", id: revoked }), /409/);
      assert.equal((await step(offline)).accessDenied, true);
      assert.deepEqual(offline.pending(), pending);
      await manage(owner, { action: "resume", id: retained });
      const trusted = connect(mac);
      grade(trusted.db, "easy");
      assert.equal((await step(trusted)).pending, 0);
      await run("--verify", backup);
    },
  );
}

test("unrelated or incomplete revocation sources never publish a relay", async (t) => {
  const { relay, startRelay: serve } = fixture(t);
  const other = fixture(t);
  const host = await serve();
  await (await other.startRelay()).close();
  const backup = join(relay, "..", "backup");
  await run("--backup", relay, backup);
  await host.close();
  for (const source of [other.relay, backup]) {
    const target = join(source, "..", "failed-" + (source === backup ? "missing" : "wrong"));
    await assert.rejects(
      run("--restore", backup, target, "--revocations-from", source),
      source === backup ? /unable to open/i : /different enrollment owner/,
    );
    assert(!existsSync(join(target, "access.sqlite")));
  }
  const nested = join(relay, "nested");
  await assert.rejects(run("--restore", backup, nested, "--revocations-from", relay), /outside/);
  assert(!existsSync(nested));
});

test("an older registry for the same owner cannot undo a revocation or omit a later device", async (t) => {
  const { relay, owner, phoneConfig, startRelay: serve, cleanup } = fixture(t);
  const original = await serve();
  owner.url = original.url;
  const path = (name: string) => join(relay, "..", name);
  const earlier = path("earlier");
  await run("--backup", relay, path("first"));
  await run("--restore", path("first"), earlier);
  const id = verifier(phoneConfig.token).slice(0, 16);
  await manage(owner, { action: "revoke", id });
  await run("--backup", relay, path("second"));
  await run("--restore", path("second"), path("merged"), "--revocations-from", earlier);
  const merged = await startRelay(cleanup, path("merged"));
  await assert.rejects(manage({ ...owner, url: merged.url }, { action: "resume", id }), /409/);

  // The older registry has the right owner, but it cannot tell us whether
  // the new desktop was subsequently revoked. Refuse to guess.
  const invite = credential();
  await manage(owner, { action: "invite", verifier: verifier(invite) });
  const response = await fetch(new URL("/v1/pair", owner.url), {
    method: "POST",
    headers: { Authorization: "Bearer " + invite, "Content-Type": "application/json" },
    body: JSON.stringify({ client: "desktop", verifier: verifier(credential()) }),
  });
  assert.equal(response.status, 204);
  await run("--backup", relay, path("third"));
  await assert.rejects(
    run("--restore", path("third"), path("incomplete"), "--revocations-from", earlier),
    /every archived device/,
  );
  assert(!existsSync(join(path("incomplete"), "access.sqlite")));
});
