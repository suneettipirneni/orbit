import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { launchDesktop } from "./desktop.ts";
import { bind } from "../accounts/registry.ts";
import { verifier } from "../pairing/grants.ts";
import { accounts } from "./account-fixture.ts";

test(
  "Preferences connects a separate desktop session and manages live sync",
  {
    skip: !process.env.ORBIT_SYNC_DESKTOP,
    timeout: 90000,
  },
  async (t) => {
    const { origin, mac, config, relay, db, cleanup, start, login } = await accounts(t);
    const user = await login("alex");
    bind(db, relay, user.id, "Study collection");
    await start();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const web = await browser.newPage();
    web.setDefaultTimeout(7000);
    const cdp = await web.context().newCDPSession(web);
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
    const launch = async (directory = dirname(mac)) => {
      const app = await launchDesktop(directory);
      cleanup.push(() => app.close().catch(() => {}));
      const page = await app.firstWindow();
      page.setDefaultTimeout(12000);
      page.on("pageerror", (error) => errors.push(error.message));
      const button = (name: string | RegExp) =>
        page.getByRole("button", { name, exact: typeof name === "string" });
      await button("Settings").click();
      await page
        .getByRole("navigation", { name: "Preferences" })
        .getByRole("button", { name: "Account" })
        .click();
      return { app, page, button };
    };
    const fresh = await launch(join(dirname(mac), "..", "empty"));
    await fresh.page.getByText(/This profile is local/).waitFor();
    await fresh.page.getByLabel("Account server").fill("http://example.org");
    await fresh.button("Sign in or create account").click();
    await fresh.page.getByText(/Enter an HTTPS/).waitFor();
    await fresh.app.close();
    const first = await launch();
    await first.button("Pause sync").click();
    await first.button("Resume sync").waitFor();
    await first.app.close();
    const { app, page, button } = await launch();
    await button("Resume sync").click();
    await button("Pause sync").waitFor();
    const proof = process.env.ORBIT_ACCOUNT_PROOF;
    const capture = async (name: string) => {
      if (proof)
        await page.screenshot({
          path: join(proof, name + ".png"),
          scale: "css",
          animations: "disabled",
        });
    };
    await capture("preferences");
    await page.getByLabel("Account server").fill(origin);
    await button("Sign in or create account").click();
    const code = await page.locator('code[aria-label="Desktop code"]').innerText();
    await capture("connect");
    await web.goto(origin + "/#security");
    await web.getByRole("button", { name: "Use a password" }).click();
    await web.getByLabel("Email").fill("alex@example.org");
    await web.getByLabel("Password").fill("orbit test password!");
    await web.getByRole("button", { name: "Sign in", exact: true }).click();
    await web.getByRole("button", { name: "Add passkey" }).click();
    await web.getByText("Passkey added.").waitFor();
    await web.getByRole("button", { name: "Sign out", exact: true }).click();
    await web.getByRole("button", { name: "Sign in with a passkey" }).waitFor();
    // Capture the native handoff and load it in the disposable browser.
    await app.evaluate(({ app, safeStorage, shell }) => {
      // A freshly ad-hoc signed bundle can prompt for access to a real
      // Keychain item from an earlier build. Exercise the locked-keychain
      // path in that bundle. Development Electron still tests persistence
      // when its secure store is available.
      if (app.isPackaged) safeStorage.isAsyncEncryptionAvailable = async () => false;
      shell.openExternal = async (url: string) => {
        process.env.ORBIT_TEST_HANDOFF = url;
      };
    });
    await button("Continue in browser").click();
    const handoff = await app.evaluate(() => process.env.ORBIT_TEST_HANDOFF);
    assert.equal(handoff, origin + "/#desktop");
    await web.goto(handoff);
    await web.getByRole("button", { name: "Sign in with a passkey" }).click();
    await web.getByLabel("Device code").fill(code);
    await web.getByRole("button", { name: "Approve device sign-in" }).click();
    await web.getByText("Device sign-in approved").waitFor();
    await button(/^Approve Desktop/).click();
    await button(/^Pause Desktop/).waitFor();
    await page.getByText("This Mac", { exact: true }).waitFor();
    const read = () =>
      fetch(config.url, {
        method: "POST",
        headers: { authorization: "Bearer " + config.token, "content-type": "application/json" },
        body: JSON.stringify({ protocol: 6, cursor: 0, packets: [], wait: false }),
      });
    assert.equal((await read()).status, 200);
    assert.equal(
      await page.getByText(verifier(config.token).slice(0, 16), { exact: true }).count(),
      2,
    );
    assert(!(await page.content()).includes(config.token));
    await page.getByText(/Last synced/).waitFor();
    await capture("connected");
    const memoryOnly = await page.getByText(/Secure storage is unavailable/).count();
    if (process.env.ORBIT_TEST_PACKAGED) assert.equal(memoryOnly, 1);
    if (!memoryOnly) await app.close();
    const again = memoryOnly ? { page, button } : await launch();
    await again.button(/^Pause Desktop/).waitFor();
    await again.button("Sign out").click();
    await again.page
      .getByRole("dialog")
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await again.button("Sign in or create account").waitFor();
    assert.equal((await read()).status, 401);
    assert.deepEqual(errors, []);
  },
);
