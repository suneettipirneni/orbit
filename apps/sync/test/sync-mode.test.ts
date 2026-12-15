import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { fixture } from "./fixture.ts";

// Point a valid legacy account at a recorder. A request counts as a leak
// even if the service rejects it before the collection can be uploaded.
async function legacyAccount(t: TestContext, folder: string) {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    req.resume();
    requests.push(req.url ?? "");
    res.writeHead(503).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === "object");
  const path = join(folder, ".orbit-sync.json");
  writeFileSync(
    path,
    JSON.stringify({
      account: "previous user",
      hkey: "fixture",
      automatic: true,
      mediaEnabled: true,
      periodicMinutes: 1,
      timeoutSeconds: 30,
      currentEndpoint: "",
      endpoint: "http://127.0.0.1:" + address.port + "/",
    }),
  );
  return { path, requests };
}

function open(folder: string, cleanup: ReturnType<typeof fixture>["cleanup"]) {
  const owner = startWorkspaceEngine({
    databasePath: join(folder, "collection.anki2"),
    profile: "Study",
    automaticSync: true,
  });
  cleanup.push(async () => {
    owner.close();
    await owner.closed;
  });
  return owner;
}

test("paired owners ignore even a signed-in Anki profile across startup, manual commands, replacement and quit", async (t) => {
  const { mac, config, startRelay, cleanup } = fixture(t);
  config.url = (await startRelay()).url;
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const { path, requests } = await legacyAccount(t, mac);
  const owner = open(mac, cleanup);
  const { call } = owner;
  await call("library", {});
  const overview = await call("syncOverview", {});
  assert.equal(overview.mode, "orbit");
  assert.equal(overview.account, "");
  assert.equal(overview.endpoint, "");
  assert.equal(overview.lastSync, 0);
  assert(overview.cards > 0);
  assert.equal(await call("workspacePrompt", {}), null);
  const rejected = /Anki sync is unavailable/;
  const identity = { profile: "Study", version: overview.settingsVersion };
  await assert.rejects(
    call("signInToSync", { ...identity, username: "a", password: "b", ticket: "old" }),
    rejected,
  );
  await assert.rejects(call("disconnectSyncAccount", identity), rejected);
  await assert.rejects(call("checkSyncStatus", {}), rejected);
  await assert.rejects(
    call("saveSyncSettings", { ...identity, settings: overview, fullSync: true }),
    rejected,
  );
  await assert.rejects(call("stopMediaSync", { ticket: "old" }), rejected);
  await assert.rejects(call("cancelSyncSignIn", { ticket: "old" }), rejected);
  await assert.rejects(
    call("answerWorkspacePrompt", { ticket: "old", accepted: true, direction: "upload" }),
    rejected,
  );
  const { folder, profile, collectionId } = await call("backupLocation", {});
  const before = readdirSync(folder);
  for (const backup of [false, true])
    await assert.rejects(
      call("releaseCollectionForImport", { profile, collectionId, backup }),
      /separate local profile/,
    );
  assert.deepEqual(readdirSync(folder), before);
  await call("native", { action: "sync" });
  await call("orbitSyncStep", { wait: false });
  await delay(1100);
  await call("quitWorkspace", {});
  await owner.closed;
  assert.equal(requests.length, 0);

  // The leading dot distinguishes Anki preferences from Orbit pairing.
  // A broken preferences file must not prevent Orbit startup or status.
  writeFileSync(path, "{");
  const restarted = open(mac, cleanup);
  assert.equal((await restarted.call("syncOverview", {})).mode, "orbit");
  assert((await restarted.call("syncActivity", {})).orbit);
  await restarted.call("quitWorkspace", {});
  await restarted.closed;
});

test("a restored Anki collection stays quiet through rollback and quit, then resumes on restart", async (t) => {
  const { mac, cleanup } = fixture(t);
  const folder = join(mac, "..", "legacy");
  const databasePath = join(folder, "collection.anki2");
  openCollection(databasePath, { create: true }).close();
  const { requests } = await legacyAccount(t, folder);
  const owner = open(folder, cleanup);
  const { call } = owner;
  assert.equal((await call("syncOverview", {})).mode, "anki");
  assert.equal(await call("orbitSyncStep", { wait: false }), null);
  assert.equal(await call("orbitMediaStep", { wait: false }), null);

  // Simulate the worker handoff after a backup restore, followed by a
  // second import that rolls back to that same restored database.
  for (const restoredBackup of [true, false]) {
    const { profile, collectionId } = await call("transferContext", {});
    await call("releaseCollectionForImport", { profile, collectionId, backup: true });
    await call("resumeImportedCollection", { profile, restoredBackup });
  }
  await call("library", {});
  await delay(1100);
  await call("quitWorkspace", {});
  await owner.closed;
  assert.equal(requests.length, 0);
  assert(!existsSync(join(folder, "backups")));

  // Positive control. The saved account and automatic setting survived.
  const restarted = open(folder, cleanup);
  await restarted.call("quitWorkspace", {});
  await restarted.closed;
  assert(requests.includes("/sync/meta"));
});
