import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import type { BrowserWindow } from "electron";
import { accountFile } from "../src/account-storage.ts";

// Keep Electron at the boundary. Exercise the same handler registrations,
// sender checks, queues and disposal paths as a workspace window.
const handlers = new Map<string, (...args: unknown[]) => unknown>();
const opened: string[] = [];
const app = new EventEmitter();
Object.assign(globalThis, {
  desktopFixture: {
    app,
    ipcMain: { handle: handlers.set.bind(handlers), removeHandler: handlers.delete.bind(handlers) },
    safeStorage: { isAsyncEncryptionAvailable: () => false },
    shell: { openExternal: (url: string) => opened.push(url) },
  },
});
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === "electron")
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const {ipcMain,safeStorage,shell,app}=globalThis.desktopFixture;export const Menu={};",
      };
    return next(id, context);
  },
});
after(() => hooks.deregister());
const { installSyncAccount } = await import("../src/sync-account.ts");
const { installClozeSuggestion } = await import("../src/cloze-suggestion.ts");
const origin = "https://workspace.example";
function workspace() {
  const mainFrame = { url: origin + "/" };
  const webContents = Object.assign(new EventEmitter(), { mainFrame });
  const window = Object.assign(new EventEmitter(), { webContents, isDestroyed: () => false });
  const event = { sender: webContents, senderFrame: mainFrame };
  return { window: window as unknown as BrowserWindow, event };
}
test("account IPC serializes sign-in, keeps unavailable storage ephemeral and expires the session", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "orbit-login-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { window, event } = workspace();
  const account = {
    id: "student",
    name: "Student",
    email: "student@example.org",
    collections: [],
    keys: [],
  };
  const replies = [
    { user_code: "ABCD2345", device_code: "cancel" },
    { user_code: "EFGH2345", device_code: "approve" },
    { error: "authorization_pending" },
    { access_token: "test" },
    account,
    account,
  ];
  t.mock.method(globalThis, "fetch", async () =>
    replies.length ? Response.json(replies.shift()) : new Response(null, { status: 401 }),
  );
  installSyncAccount(
    window,
    origin,
    folder,
    accountFile(folder, folder),
    () => Promise.reject(Error("Unexpected call")),
    () => assert.fail("Unexpected enrollment"),
  );
  const handler = handlers.get("orbit:account")!;
  assert.throws(
    () => handler({ ...event, senderFrame: {} }, { action: "read" }),
    /Only the workspace/,
  );
  const run = async (action: string, server = "https://example.org") =>
    (await handler(event, {
      action,
      origin: server,
    })) as import("@orbit/contracts").AccountPreferences;
  assert.match((await run("begin", "http://example.org")).error!, /HTTPS/);
  assert.equal((await run("begin")).code, "ABCD2345");
  assert.equal((await run("cancel")).code, undefined);
  assert.equal((await run("begin")).code, "EFGH2345");
  await run("verify");
  assert.deepEqual(opened, ["https://example.org/#desktop"]);
  const [pending, approved] = await Promise.all([run("poll"), run("poll")]);
  assert.equal(pending.code, "EFGH2345");
  assert.equal(approved.memoryOnly, true);
  assert.deepEqual(approved.account, account);
  await run("passkeys");
  assert.equal(opened.at(-1), "https://example.org/#security");
  assert.match((await run("read")).error!, /session ended/);
  assert.equal((await run("read")).account, undefined);
  window.emit("closed");
  assert.ok(!handlers.has("orbit:account"));
});

test(
  "cloze suggestions validate selection, cancel work on navigation and release IPC handlers",
  { skip: process.platform === "win32" },
  async (t) => {
    const folder = await mkdtemp(join(tmpdir(), "orbit-cloze-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const executable = join(folder, "helper");
    await writeFile(executable, '#!/bin/sh\ncat >/dev/null\necho \'{"answer":"Basalt"}\'\n', {
      mode: 0o700,
    });
    const { window, event } = workspace();
    installClozeSuggestion(window, origin, executable);
    const suggest = handlers.get("orbit:cloze-suggest")!;
    assert.deepEqual(await suggest(event, "1", "An example of igneous rock is Basalt."), {
      answer: "Basalt",
    });
    assert.match(((await suggest(event, "2", " ")) as { error: string }).error, /1,600/);
    const pending = suggest(event, "3", "Basalt");
    window.webContents.emit("did-navigate");
    assert.match(((await pending) as { error: string }).error, /did not finish/);
    window.emit("closed");
    assert.ok(!handlers.has("orbit:cloze-suggest"));
  },
);

test("files opened before launch are deduplicated and drain in order after a failed import", async () => {
  const { receivePackageFiles } = await import("../src/package-files.ts");
  const queue = receivePackageFiles();
  let prevented = 0;
  const event = { preventDefault: () => prevented++ };
  for (const path of ["skip.txt", "deck.apkg", "deck.apkg"]) app.emit("open-file", event, path);
  app.emit("second-instance", {}, ["Orbit", "--ignored.apkg", "later.ankipatch"], process.cwd());
  const files: string[] = [];
  const errors: string[] = [];
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  queue.ready(
    async (path) => {
      files.push(path);
      if (files.length === 1) throw Error("unreadable");
      finish();
    },
    (title) => errors.push(title),
  );
  await finished;
  assert.deepEqual(files, [
    join(process.cwd(), "deck.apkg"),
    join(process.cwd(), "later.ankipatch"),
  ]);
  assert.equal(prevented, 2);
  assert.deepEqual(errors, ["Could not open deck.apkg"]);
  queue.suspend();
});

test("profile discovery honors saved choices, ignores stale choices and protects an occupied default path", async (t) => {
  const { desktopProfile } = await import("../src/profiles.ts");
  const base = await mkdtemp(join(tmpdir(), "orbit-profiles-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const read = () => desktopProfile(base, base);
  assert.equal((await read()).create, true);
  await writeFile(join(base, "User 1"), "occupied");
  await assert.rejects(read, /default profile folder/);
  for (const name of ["A", "B"]) {
    await mkdir(join(base, name));
    await writeFile(join(base, name, "collection.anki2"), "");
  }
  const prefs = join(base, "active-profile.json");
  await writeFile(prefs, JSON.stringify({ name: "B" }));
  assert.equal((await read()).name, "B");
  await writeFile(prefs, JSON.stringify({ name: "retired" }));
  assert.equal((await read()).name, "A");
});

test("a paired profile retains its origin through account errors and sign-out", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "orbit-paired-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const { window, event } = workspace();
  t.after(() => {
    window.emit("closed");
  });
  const server = "https://relay.example";
  await writeFile(
    join(folder, "orbit-sync.json"),
    JSON.stringify({ url: server + "/c/" + "a".repeat(64) + "/v1/changes", token: "test-device" }),
  );
  await writeFile(join(folder, "join.orbit"), "pending");
  const account = { name: "Student", email: "student@example.org", collections: [], keys: [] };
  const replies = [
    Response.json({ user_code: "ABCD2345", device_code: "approve" }),
    Response.json({ access_token: "test" }),
    Response.json(account),
    new Response(null, { status: 409 }),
    Response.json({}),
    Response.json(account),
    new Response(null, { status: 500 }),
    new Response(null, { status: 204 }),
  ];
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(new URL(url).pathname);
    return replies.shift()!;
  });
  installSyncAccount(
    window,
    origin,
    folder,
    accountFile(folder, folder),
    async () => {
      throw Error("Unexpected backend call");
    },
    () => assert.fail("Already enrolled"),
  );
  const handler = handlers.get("orbit:account")!;
  const run = async (input: import("@orbit/contracts").AccountAction) =>
    (await handler(event, input)) as import("@orbit/contracts").AccountPreferences;
  const local = await run({ action: "read" });
  assert.equal(local.origin, server);
  assert.equal(local.invitation, true);
  await run({ action: "begin", origin: "https://accounts.example" });
  assert.deepEqual((await run({ action: "poll" })).account, account);
  const change = { collection: "collection", device: local.device! };
  assert.match(
    (await run({ action: "change", change: { ...change, name: "Laptop" } })).error!,
    /Access has changed/,
  );
  assert.match(requests.at(-1)!, /devices\/rename$/);
  assert.deepEqual(
    (await run({ action: "change", change: { ...change, enable: false } })).account,
    account,
  );
  assert.match(requests.at(-2)!, /access$/);
  assert.match((await run({ action: "signOut" })).error!, /reach your account/);
  assert.deepEqual(await run({ action: "signOut" }), local);
  assert.equal(replies.length, 0);
});
