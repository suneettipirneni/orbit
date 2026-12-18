import { desktopCode } from "../../desktop/src/pairing.ts";
import { scanInvitation } from "../../../packages/study-sync/src/provision/pairing.ts";
import { beginLogin, pollLogin } from "../../../packages/study-sync/src/provision/index.ts";
import { provisionSync } from "../../desktop/src/provision-sync.ts";
import { openCollection } from "@orbit/anki-core";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { join } from "node:path";
import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { enrollment } from "./enrollment.ts";
import { publishSeed } from "../pairing/publish.ts";
import { joinReplica } from "../join.ts";
import { ownerRequest } from "../pairing/owner-request.ts";
import { fixture, grade } from "../test/fixture.ts";
import { checkReplicas, signal, step } from "../test/deck-fixture.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";

async function worker(t: TestContext) {
  const group = fixture(t);
  const script = readFileSync("dist/worker/index.js", "utf8");
  const inbox = new Map<string, string>();
  const options = convertV4MiniflareOptions({
    resourcePersistencePath: join(group.relay, "state"),
    modulesRoot: "dist/worker",
    bindings: {
      BETA_EMAILS: "alice@example.com, Bob@example.com,blocked@example.com",
      EMAIL_FROM: "beta@example.org",
    },
    serviceBindings: {
      ASSETS: async (req: Request) => {
        const path = new URL(req.url).pathname;
        const [file, mime] = (
          {
            "/": ["index.html", "text/html"],
            "/icon.svg": ["icon.svg", "image/svg+xml"],
            "/account.js": ["account.js", "text/javascript"],
            "/account.css": ["account.css", "text/css"],
          } as Record<string, string[]>
        )[path];
        return new Response(readFileSync("../dist/accounts/" + file), {
          headers: { "content-type": mime },
        });
      },
      MAILBOX: async (req: Request) => {
        const { to, text } = await req.json();
        inbox.set(to, text.match(/\b[0-9]{6}\b/)[0]);
        return new Response(null, { status: 204 });
      },
    },
    modules: [
      // Inject a local mailbox only into the test module. Production never
      // exposes or logs a code, even when no provider has been configured.
      {
        type: "ESModule",
        path: "dist/worker/test.js",
        contents: `
        import {Accounts as Directory} from "./index.js";
        export {default,Collection} from "./index.js";
        export class Accounts extends Directory {
          constructor(ctx,env){
            super(ctx,{...env,EMAIL:{send: message=>message.to==="blocked@example.com"?Promise.reject(Error("simulated rejection")):env.MAILBOX.fetch("https://test/",{method:"POST",body:JSON.stringify(message)})}});
          }
        }
      `,
      },
      { type: "ESModule", path: "dist/worker/index.js" },
      {
        type: "CompiledWasm",
        path:
          "dist/worker/" +
          readdirSync("dist/worker").find((x) => x.endsWith(".wasm") && script.includes(x)),
      },
    ],
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    durableObjects: {
      ACCOUNTS: { className: "Accounts", useSQLite: true },
      COLLECTIONS: { className: "Collection", useSQLite: true },
    },
    r2Buckets: ["BLOBS"],
  });
  let mf = new Miniflare(options);
  group.cleanup.push(() => mf.dispose());
  const url = await mf.ready;
  const bucket = await mf.getR2Bucket("BLOBS");
  await bucket.put(url.hostname + "/enrollment.json", enrollment(group.relay));
  group.config.url = group.owner.url = new URL("/v1/changes", url).href;
  async function restart() {
    await mf.dispose();
    mf = new Miniflare(options);
    group.config.url = group.owner.url = new URL("/v1/changes", await mf.ready).href;
  }
  return { ...group, bucket, url, mf, restart, inbox };
}

test("real replicas keep one grade after a lost reply, competing offline study and retry", async (t) => {
  const { connect, mac, phone, owner } = await worker(t);
  assert.equal((await manage(owner, { action: "list" })).length, 2);
  const a = connect(mac),
    b = connect(phone);
  grade(a.db, "easy");
  grade(b.db, "good");
  assert.equal((await a.exchange(signal())).head, 1);
  await step(b);
  await step(a);
  await step(b);
  for (const peer of [a, b]) {
    assert.deepEqual(peer.status(), { cursor: 2, pending: 0, conflicts: 1 });
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  }
});

test("encrypted attachment bytes use R2 and arrive intact", async (t) => {
  const { configFor, mac, phone, cleanup, bucket } = await worker(t);
  const bytes = Buffer.alloc(150000, 37);
  writeFileSync(join(mac, "collection.media", "voice.wav"), bytes);
  for (const dir of [mac, phone]) {
    mkdirSync(join(dir, "collection.media"), { recursive: true });
    const journal = openOrbitMedia(join(dir, "collection.media"), configFor(dir));
    cleanup.push(() => journal.close());
    for (let i = 0; i < 12; i++) {
      const state = await journal.step(false);
      if (!state.more && !state.pending) break;
    }
  }
  assert.deepEqual(readFileSync(join(phone, "collection.media", "voice.wav")), bytes);
  assert((await bucket.list()).objects.some((o) => o.key.includes("/log/")));
});

test("only one device can claim an invitation and revocation wakes a poll", async (t) => {
  const { owner, config } = await worker(t);
  const invite = credential(),
    token = credential();
  await manage(owner, { action: "invite", token: invite });
  const claim = (key: string) =>
    fetch(new URL("/v1/pair", config.url), {
      method: "POST",
      headers: { authorization: "Bearer " + invite },
      body: JSON.stringify({ client: "ios", verifier: verifier(key) }),
    });
  assert.equal((await claim(token)).status, 204);
  assert.equal((await claim(token)).status, 204);
  assert.equal((await claim(credential())).status, 409);
  const poll = fetch(config.url, {
    method: "POST",
    headers: { authorization: "Bearer " + token },
    body: JSON.stringify({ protocol: 6, cursor: 0, packets: [], wait: true }),
    signal: signal(),
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  await manage(owner, { action: "revoke", id: verifier(token).slice(0, 16) });
  assert.equal((await poll).status, 401);
});

test("a fresh isolate restores fragmented edits and a previously revoked device stays out", async (t) => {
  const { connect, mac, phone, owner, phoneConfig, config, restart } = await worker(t);
  const a = connect(mac);
  const deck = a.db.invoke<{ common: { other: string } }>("GetDeck", { did: 1 });
  deck.common.other = Buffer.from(
    JSON.stringify({ studyAddon: "Offline astronomy notes. ".repeat(4000) }),
  ).toString("base64");
  a.db.invoke("UpdateDeck", deck);
  await checkReplicas([a], 0);
  assert(a.status().cursor > 1);
  const cursor = a.status().cursor;
  await manage(owner, { action: "revoke", id: verifier(phoneConfig.token).slice(0, 16) });
  await restart();
  assert.equal((await step(connect(phone))).accessDenied, true);
  const request = await fetch(config.url, {
    method: "POST",
    headers: { authorization: "Bearer " + config.token },
    body: JSON.stringify({ cursor: 0, protocol: 6, packets: [] }),
  });
  assert.equal(request.status, 200);
  const data = await request.json();
  assert.equal(data.head, cursor);
  assert.equal(data.changes[0].verdict, "staged");
});

test("a new device joins from a sealed R2 seed, then receives a deck edit via long poll", async (t) => {
  const { config, mac, relay, bucket, url, connect, owner } = await worker(t);
  const invite = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", token: invite.token });
  for (const id of readdirSync(join(relay, "objects")))
    await bucket.put(url.hostname + "/seed/" + id, readFileSync(join(relay, "objects", id)));
  const target = join(relay, "..", "new");
  await joinReplica(invite, target, signal());
  const token = JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8")).token;
  const peer = connect(target, undefined, token),
    writer = connect(mac);
  const poll = peer.step(true, signal());
  await new Promise((resolve) => setTimeout(resolve, 80));
  writer.db.invoke("RenameDeck", { deckId: 1, newName: "Orbit physics" });
  await step(writer);
  assert.equal((await poll).cursor, 1);
  assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE id=1"), [["Orbit physics"]]);
});

test("resume interrupted pairing, grade offline and deliver one review to both other profiles", async (t) => {
  const { config, mac, phone: tablet, relay, bucket, url, connect, owner } = await worker(t);
  const invite = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", token: invite.token });
  const target = join(relay, "..", "joining-phone");
  const objects = join(relay, "objects");
  const put = (id: string) =>
    bucket.put(url.hostname + "/seed/" + id, readFileSync(join(objects, id)));

  // The invitation has been claimed when the database download fails.
  // Remove the manifest before retry so only the saved pairing state can
  // complete the install. A fresh claim would need another invitation.
  await put(invite.manifest);
  await assert.rejects(joinReplica(invite, target, signal()), /404/);
  assert.equal(existsSync(target), false);
  await bucket.delete(url.hostname + "/seed/" + invite.manifest);
  for (const id of readdirSync(objects)) if (id !== invite.manifest) await put(id);
  await joinReplica(invite, target, signal());

  const token = JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8")).token;
  const phone = connect(target, undefined, token);
  const desktop = connect(mac);
  const pad = connect(tablet);
  grade(phone.db, "good");
  assert.equal(phone.status().pending, 1);
  for (const peer of [desktop, pad]) assert.deepEqual(peer.db.query("SELECT id FROM revlog"), []);
  // The server commits the grade, but the phone loses the response and
  // must retry. The tablet catches up after the desktop has already read it.
  assert.equal((await phone.exchange(signal())).head, 1);
  await step(desktop);
  await checkReplicas([phone, desktop, pad], 0);
  assert.equal(pad.status().cursor, 1);
  assert.deepEqual(pad.db.query("SELECT ease FROM revlog"), [[3]]);
});

test("paused writes stay queued and a stale resume cannot override maintenance", async (t) => {
  const { owner, mac, connect } = await worker(t);
  const writer = connect(mac);
  grade(writer.db, "good");
  const pending = writer.pending();
  const change = (paused: boolean, revision: number) =>
    ownerRequest(owner, "/v1/service", { paused, revision });
  assert.equal((await change(true, 0)).status, 204);
  assert.equal((await change(false, 0)).status, 409);
  await assert.rejects(writer.exchange(signal()));
  assert.deepEqual(writer.pending(), pending);
  assert.equal((await change(false, 1)).status, 204);
  assert.equal((await step(writer)).cursor, 1);
});

test("one Worker isolates each hostname's grants and history", async (t) => {
  const { mf, bucket, config, connect, mac } = await worker(t);
  const second = fixture(t);
  const host = "second.example.org";
  await bucket.put(host + "/enrollment.json", enrollment(second.relay));
  const a = connect(mac);
  grade(a.db, "good");
  await step(a);
  const read = (token: string) =>
    mf.dispatchFetch("https://" + host + "/v1/changes", {
      method: "POST",
      headers: { authorization: "Bearer " + token },
      body: JSON.stringify({ cursor: 0, protocol: 6, packets: [] }),
    });
  assert.equal((await read(config.token)).status, 401);
  const result = await read(second.config.token);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).head, 0);
});

test("a changed retry rolls back earlier rows and stale checkpoints fence the whole upload", async (t) => {
  const { config, connect, mac } = await worker(t);
  const a = connect(mac);
  grade(a.db, "good");
  const original = a.pending().packets[0];
  const changed = {
    ...original,
    body: original.body.slice(0, -2) + (original.body.endsWith("00") ? "ff" : "00"),
  };
  const submit = (packets: (typeof original)[], checkpoint: string) =>
    fetch(config.url, {
      method: "POST",
      headers: { authorization: "Bearer " + config.token },
      body: JSON.stringify({ cursor: 0, protocol: 6, checkpoint, packets }),
    });
  const zero = "0".repeat(64);
  assert.equal((await submit([original, changed], zero)).status, 409);
  assert.equal((await submit([original], "1".repeat(64))).status, 412);
  assert.equal((await (await submit([], zero)).json()).head, 0);
  assert.equal((await step(a)).cursor, 1);
  assert.equal(a.status().conflicts, 0);
});

test("an empty deployment answers health checks and refuses sync until enrolled", async (t) => {
  const { mf } = await worker(t);
  const host = "https://empty.example";
  assert.equal((await mf.dispatchFetch(host + "/healthz")).status, 204);
  assert.equal((await mf.dispatchFetch(host + "/v1/service")).status, 401);
  const response = await mf.dispatchFetch(host + "/v1/service", {
    headers: { authorization: "Bearer " + credential() },
  });
  assert.equal(response.status, 503);
});

test("two accounts on one origin approve only their own grants and sign-out blocks replay", async (t) => {
  const { url, bucket, relay, owner, config, connect, mac, inbox } = await worker(t);
  const second = fixture(t);
  async function api(path: string, cookie = "", data?: object) {
    return fetch(new URL("/api/" + path, url), {
      method: data ? "POST" : "GET",
      headers: { origin: url.origin, cookie, "content-type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });
  }
  const send = "auth/email-otp/send-verification-otp";
  const verify = "auth/sign-in/email-otp";
  assert.equal(
    (await api("auth/sign-up/email", "", { email: "alice@example.com", password: credential() }))
      .status,
    403,
  );
  assert.equal(
    (
      await api("auth/passkey/generate-register-options", "", {
        signup: { name: "Mallory", email: "mallory@example.com" },
      })
    ).status,
    403,
  );
  assert.equal((await api(send, "", { email: "mallory@example.com" })).status, 200);
  assert.equal((await api(send, "", { email: "blocked@example.com" })).status, 503);
  assert.equal(inbox.size, 0);
  assert.equal(
    (await api(verify, "", { email: "mallory@example.com", otp: "000000" })).status,
    400,
  );
  async function signup(name: string) {
    const email = name + "@example.com";
    assert.equal((await api(send, "", { email: email.toUpperCase() })).status, 200);
    const otp = inbox.get(email);
    assert(otp);
    const response = await api(verify, "", { email, otp });
    assert.equal(response.status, 200);
    const cookie = response.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const read = async () => {
      const r = await api("account", cookie);
      assert.equal(r.status, 200);
      return r.json();
    };
    const { id, collections } = await read();
    assert.deepEqual(collections, []);
    return { id, cookie, read };
  }
  const a = await signup("alice"),
    b = await signup("bob");
  const id = credential(),
    other = credential();
  async function install(key: string, userId: string, directory: string, token: string) {
    await bucket.put(
      url.hostname + "/c/" + key + "/enrollment.json",
      enrollment(directory, userId),
    );
    const list = () =>
      fetch(new URL("/c/" + key + "/v1/sessions", url), {
        method: "POST",
        headers: { authorization: "Bearer " + token },
        body: JSON.stringify({ action: "list" }),
      });
    assert.equal((await list()).status, 401);
    return list;
  }
  const list = await install(id, a.id, relay, owner.token);
  const listB = await install(other, b.id, second.relay, second.owner.token);
  const [collection] = (await a.read()).collections;
  assert.equal(collection.id, id);
  assert(
    collection.devices.some((d: { id: string }) => d.id === verifier(owner.token).slice(0, 16)),
  );
  assert.deepEqual(
    (await b.read()).collections.map((c: { id: string }) => c.id),
    [other],
  );
  const command = { collection: id, device: verifier(owner.token).slice(0, 16), enable: true };
  assert.equal((await api("access", b.cookie, command)).status, 404);
  assert.equal((await api("access", a.cookie, command)).status, 204);
  assert.equal((await list()).status, 200);
  assert.equal((await listB()).status, 401);
  // A valid sign-in only identifies the account. Each grant still needs
  // approval, including a one-time invitation used to install a second copy.
  config.url = owner.url = new URL("/c/" + id + "/v1/changes", url).href;
  const approve = async (token: string, enable = true) => {
    const r = await api("access", a.cookie, {
      ...command,
      device: verifier(token).slice(0, 16),
      enable,
    });
    assert.equal(r.status, 204);
  };
  const invite = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", token: invite.token });
  for (const digest of readdirSync(join(relay, "objects")))
    await bucket.put(
      url.hostname + "/c/" + id + "/seed/" + digest,
      readFileSync(join(relay, "objects", digest)),
    );
  await approve(invite.token);
  const target = join(relay, "..", "joined");
  await joinReplica(invite, target, signal());
  const token = JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8")).token;
  const peer = connect(target, undefined, token);
  const desktop = connect(mac);
  grade(desktop.db, "good");
  assert.equal((await step(desktop)).accessDenied, true);
  assert.equal(desktop.status().pending, 1);
  await approve(config.token);
  await step(desktop);
  await step(peer);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
  const wrong = await fetch(new URL("/c/" + other + "/v1/changes", url), {
    method: "POST",
    headers: { authorization: "Bearer " + token },
    body: "{}",
  });
  assert.equal(wrong.status, 401);
  const challenge = await beginLogin(url.origin, "orbit-ios");
  assert.equal(
    (await api("auth/device/approve", a.cookie, { userCode: challenge.code })).status,
    200,
  );
  assert((await pollLogin(challenge))?.token);
  const code = async (path: string, data: object) =>
    fetch(new URL("/api/auth/device/" + path, url), {
      method: "POST",
      headers: { origin: url.origin, "x-orbit-desktop": "1", "content-type": "application/json" },
      body: JSON.stringify({ client_id: "orbit-desktop", ...data }),
    });
  const { user_code, device_code } = await (await code("code", {})).json();
  assert.equal((await api("auth/device/approve", a.cookie, { userCode: user_code })).status, 200);
  const { access_token } = await (
    await code("token", { device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" })
  ).json();
  const session = await fetch(new URL("/api/account", url), {
    headers: { "x-orbit-desktop": "1", authorization: "Bearer " + access_token },
  });
  assert.equal((await session.json()).id, a.id);
  // Start the same flow as Settings with a real unpaired local profile.
  const source = join(relay, "..", "local");
  mkdirSync(source);
  {
    using _db = openCollection(join(source, "collection.anki2"), { create: true });
  }
  const name = await provisionSync(source, relay, { origin: url.origin, token: access_token });
  const folder = join(source, "..", name);
  const link = JSON.parse(readFileSync(join(folder, "orbit-sync.json"), "utf8"));
  const hosted = (await a.read()).collections.find((c: { id: string }) => link.url.includes(c.id));
  assert(hosted.devices.find((d: { client: string }) => d.client === "desktop").approved);
  const login = { origin: url.origin, token: access_token };
  const first = scanInvitation(await desktopCode(folder, login, await a.read()));
  await joinReplica(first, join(source, "..", "first-qr"), signal());
  const secondQR = scanInvitation(await desktopCode(folder, login, await a.read()));
  assert.notEqual(first.token, secondQR.token);
  await joinReplica(secondQR, join(source, "..", "next-qr"), signal());
  assert.equal((await b.read()).collections.length, 1);
  assert.equal(existsSync(join(source, "orbit-sync.json")), false);
  const read = () =>
    fetch(link.url, {
      method: "POST",
      headers: { authorization: "Bearer " + link.token },
      body: JSON.stringify({ protocol: 6, cursor: 0, packets: [] }),
    });
  assert.equal((await read()).status, 200);
  assert.equal((await fetch(new URL("/api/provision/" + credential(), url))).status, 403);
  assert.equal((await api("auth/passkey/generate-register-options", a.cookie, {})).status, 200);
  assert.equal((await api("auth/sign-out", a.cookie, {})).status, 200);
  assert.equal((await list()).status, 401);
  assert.equal((await step(peer)).accessDenied, true);
});

test(
  "desktop provisions from a verified browser code without an operator",
  {
    skip: !process.env.ORBIT_SYNC_DESKTOP,
    timeout: 60000,
  },
  async (t) => {
    const { url, relay, cleanup, inbox } = await worker(t);
    const { testOnboarding } = await import("./onboarding.ts");
    await testOnboarding(url, relay, cleanup, inbox);
  },
);
