import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openPage, fixture } from "./fixture.ts";

test(
  "a failed local library read offers cold retry and preserves the active search on refresh",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { mac, config, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Library retry",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, { reducedMotion: "reduce" });
    page.setDefaultTimeout(6500);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Fail only the read from the collection owner. A relay outage alone
    // should never make a local library read fail.
    let failure = "First library read failed";
    await page.route("**/api", (route) => {
      if (failure && route.request().postDataJSON().command === "library") {
        return route.fulfill({ status: 503, json: { error: failure } });
      }
      return route.continue();
    });
    await page.goto(api.url);
    await page.getByText(failure).waitFor();
    failure = "";
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    const input = page.getByRole("searchbox", { name: "Find deck" });
    await input.fill("Def");
    const original = await input.elementHandle();
    const deck = page.locator('.queue button[aria-label="Default"]').first();
    await deck.waitFor();
    const refresh = () =>
      page.evaluate(() => {
        window.dispatchEvent(new Event("orbit:refresh"));
      });
    failure = "Could not refresh the decks";
    const message = page.getByText(failure);
    await refresh();
    await message.first().waitFor();
    assert(await deck.isVisible());
    assert(await original.evaluate((el) => el === document.activeElement));
    failure = "";
    await refresh();
    await message.first().waitFor({ state: "hidden" });
    assert(await original.evaluate((el) => el === document.activeElement));
    assert.equal(await input.inputValue(), "Def");
    assert(await deck.isVisible());
    assert.deepEqual(errors, []);
  },
);
