// Real renderer + browser, with Miniflare capturing mail. Intercept only
// Electron's relaunch so a test cannot leave an orphan application running.
import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync, readFileSync, mkdirSync } from "node:fs";
import { chromium } from "playwright-core";
import { launchDesktop } from "../test/desktop.ts";
import { openCollection } from "@orbit/anki-core";

export async function testOnboarding(
  url: URL,
  relay: string,
  cleanup: Array<() => Promise<void> | void>,
  inbox: Map<string, string>,
) {
  const base = join(relay, "test-desktop");
  const original = join(base, "Local");
  mkdirSync(original, { recursive: true });
  {
    using _db = openCollection(join(original, "collection.anki2"), { create: true });
  }
  const app = await launchDesktop(base);
  cleanup.push(() => app.close().catch(() => {}));
  await app.evaluate(({ app }) => {
    app.relaunch = () => {};
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(18000);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Settings").click();
  await page
    .getByRole("navigation", { name: "Preferences" })
    .getByRole("button", { name: "Account" })
    .click();
  await page.locator("#account-server").fill(url.origin);
  await button("Sign in or create account").click();
  const code = await page.locator('code[aria-label="Desktop code"]').innerText();
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  cleanup.push(() => browser.close());
  const web = await browser.newPage({ viewport: { width: 390, height: 844 } });
  web.setDefaultTimeout(8000);
  await web.goto(url.origin + "/#desktop");
  await web.getByLabel("Email", { exact: true }).fill("alice@example.com");
  await web.getByRole("button", { name: "Email me a code" }).click();
  await web.getByLabel("Email code").waitFor();
  await web.getByLabel("Email code").fill(inbox.get("alice@example.com")!);
  await web.getByRole("button", { name: "Sign in", exact: true }).click();
  await web.getByLabel("Device code").fill(code);
  await web.getByRole("button", { name: "Approve device sign-in" }).click();
  await button("Start syncing").click();
  const closed = app.waitForEvent("close", { timeout: 20000 });
  await button("Start syncing").last().click();
  await closed;
  const { name } = JSON.parse(readFileSync(join(base, ".electron", "active-profile.json"), "utf8"));
  assert.notEqual(name, "Local");
  assert(existsSync(join(base, name, "join.orbit")));
  assert(!existsSync(join(original, "orbit-sync.json")));
  const peer = await launchDesktop(base);
  cleanup.push(() => peer.close().catch(() => {}));
  const reopened = await peer.firstWindow();
  await reopened.getByRole("button", { name: "Settings" }).click();
  await reopened
    .getByRole("navigation", { name: "Preferences" })
    .getByRole("button", { name: "Account" })
    .click();
  await reopened.getByRole("button", { name: "Sync now" }).waitFor({ timeout: 10000 });
  await reopened.getByRole("button", { name: "Show QR code" }).click();
  await reopened.getByRole("img", { name: "Private pairing code" }).waitFor({ timeout: 5000 });
  await reopened.keyboard.press("Escape");
}
