import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { bind } from "../accounts/registry.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { accounts } from "./account-fixture.ts";
import { fixture, grade, startRelay } from "./fixture.ts";

test("Better Auth scopes collections, approvals and offline replay across sign-out and restart", async (t) => {
  const {
    db,
    cleanup,
    login,
    relay,
    get,
    post,
    start,
    access,
    config,
    owner,
    connect,
    mac,
    phone,
    phoneConfig,
    path,
  } = await accounts(t);
  assert.equal((await get()).status, 401);
  const alice = await login("alice");
  const bob = await login("bob");
  const id = String(bind(db, relay, alice.id, "Alice's cards"));
  assert.throws(() => bind(db, relay, bob.id, "Wrong account"), /another account/);
  await assert.rejects(startRelay(cleanup, relay), /failed to start/);
  const server = await start();
  const list = await (await get(alice.cookie)).json();
  assert.equal(list.collections[0].devices.length, 3);
  for (const privateValue of [
    path,
    relay,
    config.token,
    config.key,
    verifier(config.token),
    owner.token,
  ])
    assert(!JSON.stringify(list).includes(privateValue));
  assert.deepEqual((await (await get(bob.cookie)).json()).collections, []);
  assert.equal((await access("", id, config.token)).status, 401);
  assert.equal((await access(bob.cookie, id, config.token)).status, 404);
  const command = { collection: id, device: owner.device, enable: true, userId: alice.id };
  assert.equal((await post("access", bob.cookie, command)).status, 404);
  assert.equal((await post("access", alice.cookie, command, "https://wrong.example")).status, 403);
  const a = connect(mac);
  grade(a.db, "easy");
  const step = () => a.step(false, AbortSignal.timeout(4000));
  assert.equal((await step()).accessDenied, true);
  assert.equal(a.status().pending, 1);
  assert.equal((await access(alice.cookie, id, config.token)).status, 204);
  assert.equal((await step()).pending, 0);
  const b = connect(phone);
  assert.equal((await b.step(false, AbortSignal.timeout(3000))).accessDenied, true);
  assert.equal((await access(alice.cookie, id, phoneConfig.token)).status, 204);
  assert.equal((await b.step(false, AbortSignal.timeout(3000))).cursor, 1);
  assert.deepEqual(b.db.query("SELECT ease FROM revlog"), [[4]]);
  assert.equal((await access(bob.cookie, id, config.token, false)).status, 404);
  await server.close();
  await start(Number(new URL(server.url).port));
  assert.equal((await step()).cursor, 1);
  assert.equal((await post("auth/sign-out", alice.cookie, {})).status, 200);
  assert.equal((await get(alice.cookie)).status, 401);
  assert.equal((await step()).accessDenied, true);
  const again = await login("alice", false);
  assert.equal(again.id, alice.id);
  assert.equal((await step()).accessDenied, true);
  assert.equal((await access(again.cookie, id, config.token)).status, 204);
  assert.equal((await step()).cursor, 1);
  const otherBrowser = await login("alice", false);
  assert.equal((await post("auth/revoke-sessions", otherBrowser.cookie, {})).status, 200);
  assert.equal((await get(again.cookie)).status, 401);
  assert.equal((await get(bob.cookie)).status, 200);
  assert.equal((await step()).accessDenied, true);
  const last = await login("alice", false);
  assert.equal((await access(last.cookie, id, config.token)).status, 204);
  assert.equal((await step()).cursor, 1);
  db.prepare("UPDATE session SET expiresAt=? WHERE userId=?").run(
    new Date(0).toISOString(),
    alice.id,
  );
  assert.equal((await step()).accessDenied, true);
  assert.equal((await get(last.cookie)).status, 401);
});

test("separate relays on one account host keep their own grants and histories", async (t) => {
  const first = await accounts(t);
  const second = fixture(t);
  const a = await first.login("first");
  const b = await first.login("second");
  const one = String(bind(first.db, first.relay, a.id, "First"));
  const two = String(bind(first.db, second.relay, b.id, "Second"));
  await first.start();
  second.config.url = (
    await startRelay(second.cleanup, second.relay, 0, { accounts: first.path })
  ).url;
  for (const [user, id] of [
    [a, one],
    [b, two],
  ] as const) {
    const page = await (await first.get(user.cookie)).json();
    assert.deepEqual(
      page.collections.map((c: { id: string }) => c.id),
      [id],
    );
  }
  assert.equal((await first.access(a.cookie, one, first.config.token)).status, 204);
  assert.equal((await first.access(b.cookie, two, second.config.token)).status, 204);
  const sender = first.connect(first.mac);
  grade(sender.db, "good");
  assert.equal((await sender.step(false, AbortSignal.timeout(3000))).cursor, 1);
  const receiver = second.connect(second.mac);
  assert.equal((await receiver.step(false, AbortSignal.timeout(3000))).cursor, 0);
  // A credential valid on the other relay must never select its history.
  const wrong = second.connect(second.phone, undefined, first.config.token);
  assert.equal((await wrong.step(false, AbortSignal.timeout(3000))).accessDenied, true);
  assert.equal((await first.post("auth/sign-out", a.cookie, {})).status, 200);
  assert.equal((await sender.step(false, AbortSignal.timeout(3000))).accessDenied, true);
  grade(receiver.db, "easy");
  assert.equal((await receiver.step(false, AbortSignal.timeout(3000))).pending, 0);
  assert.deepEqual(receiver.db.query("SELECT ease FROM revlog"), [[4]]);
});

test("account approvals guard owner, invite, seed, media and in-flight reads", async (t) => {
  const { db, login, relay, start, access, owner, config } = await accounts(t);
  const user = await login("carol");
  const id = String(bind(db, relay, user.id, "Collection"));
  await start();
  const allow = async (token: string, enable = true) =>
    assert.equal((await access(user.cookie, id, token, enable)).status, 204);
  const request = (token: string, path: string, body?: object) =>
    fetch(new URL("/v1/" + path, config.url), {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
  const invite = credential(),
    device = credential();
  const claim = () => request(invite, "pair", { client: "ios", verifier: verifier(device) });
  await assert.rejects(manage(owner, { action: "list" }), /401/);
  assert.equal((await request(owner.token, "service")).status, 401);
  await allow(owner.token);
  assert.equal((await request(owner.token, "service")).status, 200);
  await manage(owner, { action: "invite", verifier: verifier(invite) });
  assert.equal((await claim()).status, 401);
  await allow(invite);
  assert.equal((await claim()).status, 204);
  assert.equal((await claim()).status, 204);
  const digest = credential();
  mkdirSync(join(relay, "objects"));
  writeFileSync(join(relay, "objects", digest), Buffer.alloc(32));
  const seed = () => request(device, "objects/" + digest);
  const poll = { cursor: 0, packets: [], wait: false };
  assert.equal((await seed()).status, 200);
  assert.equal((await request(device, "media", poll)).status, 200);
  await allow(config.token);
  const idle = request(device, "changes", { ...poll, protocol: 3, wait: true });
  await delay(80);
  await allow(device, false);
  await manage(owner, { action: "revoke", id: owner.device });
  assert.equal((await idle).status, 401);
  assert.equal((await seed()).status, 401);
  assert.equal((await request(device, "media", poll)).status, 401);
  assert.equal((await claim()).status, 401);
  await allow(device);
  await manage(owner, { action: "revoke", id: verifier(device).slice(0, 16) });
  assert.equal((await seed()).status, 401);
  assert.equal((await access(user.cookie, id, device)).status, 404);
});

test(
  "manage approvals in the account page on mobile and desktop",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const {
      origin,
      cleanup,
      db,
      relay,
      start,
      config,
      connect,
      mac,
      owner,
      post,
      login: otherLogin,
    } = await accounts(t);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await browser.newPage({
      viewport: { width: 360, height: 780 },
      colorScheme: "light",
    });
    page.setDefaultTimeout(5000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (["error", "warning"].includes(msg.type()) && !msg.text().includes("401 (Unauthorized)"))
        errors.push(msg.text());
    });
    const button = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: typeof name === "string" });
    const proof = process.env.ORBIT_ACCOUNT_PROOF;
    const capture = async (name: string) => {
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (proof)
        await page.screenshot({
          path: join(proof, name + ".png"),
          fullPage: true,
          animations: "disabled",
        });
    };
    await page.goto(origin);
    assert.equal(page.url(), origin + "/");
    assert.equal(await page.title(), "Orbit Sync");
    await button("Create an account").waitFor();
    await capture("signin");
    await button("Create an account").click();
    await capture("signup");
    await page.getByLabel("Name").fill("Alex");
    await page.getByLabel("Email").fill("alex@example.org");
    await button("Create a passkey").click();
    await page.getByText(/No collections yet/).waitFor();
    const id = await page.locator("#user").innerText();
    bind(db, relay, id, "Study collection");
    await start();
    await button("Refresh").click();
    await button(/^Approve Desktop/).click();
    await button(/^Pause Desktop/).waitFor();
    const a = connect(mac);
    const step = () => a.step(false, AbortSignal.timeout(4000));
    assert.equal((await step()).accessDenied, undefined);
    assert(!(await page.content()).includes(config.token));
    await page.reload();
    await button(/^Pause Desktop/).waitFor();
    await button("Rename Desktop").click();
    await page.getByLabel("New name").fill("Study Mac");
    await button("Save name").click();
    await button(/^Pause Study Mac/).waitFor();
    await button(/^Approve Device management/).click();
    await button(/^Pause Device management/).waitFor();
    await manage(owner, { action: "invite", verifier: verifier(credential()) });
    await button(/^Pause Device management/).click();
    await button(/^Approve Pairing invitation/).waitFor();
    await button("Dismiss").click();
    await capture("mobile");
    await page.setViewportSize({ width: 320, height: 720 });
    await capture("narrow");
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => document.documentElement.style.removeProperty("font-size"));
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await button(/^Pause Study Mac/).waitFor();
    await capture("desktop");
    await button(/^Pause Study Mac/).click();
    await button(/^Resume Study Mac/).waitFor();
    assert.equal((await step()).accessDenied, true);
    await button("Sign out").click();
    await button("Sign in with a passkey").click();
    await button(/^Resume Study Mac/).click();
    await button(/^Pause Study Mac/).waitFor();
    assert.equal((await step()).accessDenied, undefined);
    const security = () => page.getByRole("tab", { name: "Account" }).click();
    await security();
    await page.getByText(/only sign-in method/).waitFor();
    assert.equal(await page.locator("#user").innerText(), id);
    await button("Dismiss").click();
    await capture("account");
    const key = db.prepare("SELECT id FROM passkey WHERE userId=?").get(id);
    const cookie = (await page.context().cookies()).map((c) => c.name + "=" + c.value).join("; ");
    assert.equal((await post("passkeys/remove", cookie, { id: key!.id })).status, 409);
    await button("Sign out").click();
    await button("Use a password").click();
    assert.equal((await step()).accessDenied, true);
    await otherLogin("password");
    await page.getByLabel("Email").fill("password@example.org");
    await page.getByLabel("Password").fill("orbit test password!");
    await button("Sign in").click();
    await page.getByText("No collections yet").waitFor();
    await security();
    await button("Add passkey").click();
    await button(/^Rename /).click();
    await page.getByLabel("New name").fill("Backup key");
    await button("Save name").click();
    await button("Remove Backup key").click();
    await button("Remove passkey").click();
    await page.getByText(/Use your screen lock/).waitFor();
    await button("Sign out everywhere").click();
    await page.getByRole("dialog").getByRole("button", { name: "Sign out everywhere" }).click();
    await button("Sign in with a passkey").waitFor();

    assert.deepEqual(errors, []);
  },
);

test("passkeys require verification, fresh sessions and new identities for signup", async (t) => {
  const { login, post, db } = await accounts(t);
  const alice = await login("alice");
  const route = "auth/passkey/generate-register-options";
  const signup = { name: "Alice", email: "ALICE@example.org" };
  assert.equal((await post(route, "", { signup })).status, 409);
  assert.equal((await post(route, "", {})).status, 401);
  assert.equal((await post(route, alice.cookie, { signup })).status, 409);
  assert.equal((await post(route, alice.cookie, {}, "https://other.example")).status, 403);
  const options = await (await post(route, alice.cookie, {})).json();
  assert.equal(options.rp.id, "localhost");
  assert.equal(options.authenticatorSelection.residentKey, "required");
  assert.equal(options.authenticatorSelection.userVerification, "required");
  assert.equal(
    (await (await post("auth/passkey/generate-authenticate-options", "", {})).json())
      .userVerification,
    "required",
  );
  db.prepare("UPDATE session SET createdAt=? WHERE userId=?").run(
    new Date(0).toISOString(),
    alice.id,
  );
  assert.equal((await post(route, alice.cookie, {})).status, 403);
  assert.equal((await post("passkeys/remove", alice.cookie, { id: "any" })).status, 403);
});

test("only the approving account can redeem device access and rename its own grants", async (t) => {
  const { login, post, db, relay, start, origin, config, get } = await accounts(t);
  const a = await login("alex");
  const b = await login("blair");
  const collection = String(bind(db, relay, a.id, "Study"));
  await start();
  const change = { collection, device: verifier(config.token).slice(0, 16), name: "Desk" };
  assert.equal((await post("devices/rename", b.cookie, change)).status, 404);
  const exchange = (action: string, body: object) =>
    fetch(origin + "/api/auth/device/" + action, {
      method: "POST",
      headers: { "x-orbit-desktop": "1", "content-type": "application/json", origin },
      body: JSON.stringify({ client_id: "orbit-desktop", ...body }),
    });
  assert.equal((await post("auth/device/code", a.cookie, {})).status, 403);
  const { device_code, user_code } = await (await exchange("code", { user_id: b.id })).json();
  const approve = (cookie: string) => post("auth/device/approve", cookie, { userCode: user_code });
  assert.equal((await approve("")).status, 401);
  assert.equal((await approve(a.cookie)).status, 200);
  assert.equal((await approve(b.cookie)).status, 403);
  const redeem = () =>
    exchange("token", { device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
  const { access_token } = await (await redeem()).json();
  assert(access_token);
  assert.equal((await redeem()).ok, false);
  const headers = {
    origin,
    "x-orbit-desktop": "1",
    authorization: "Bearer " + access_token,
    "content-type": "application/json",
  };
  const read = () => fetch(origin + "/api/account", { headers });
  assert.equal((await (await read()).json()).id, a.id);
  const submit = (path: string, body: object = {}) =>
    fetch(origin + "/api/" + path, { method: "POST", headers, body: JSON.stringify(body) });
  assert.equal((await submit("auth/passkey/generate-register-options")).status, 403);
  assert.equal((await submit("devices/rename", change)).status, 204);
  const devices = (await (await get(a.cookie)).json()).collections[0].devices;
  assert(devices.some((d: { name: string }) => d.name === "Desk"));
  assert.equal((await submit("auth/sign-out")).status, 200);
  assert.equal((await read()).status, 401);
  assert.equal((await get(a.cookie)).status, 200);
  const pending = await (await exchange("code", {})).json();
  assert.equal(
    (await post("auth/device/approve", a.cookie, { userCode: pending.user_code })).status,
    200,
  );
  assert.equal((await post("auth/revoke-sessions", a.cookie, {})).status, 200);
  assert.equal(
    (
      await exchange("token", {
        device_code: pending.device_code,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      })
    ).ok,
    false,
  );
});
