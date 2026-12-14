import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.ts";
import { join } from "node:path";

test(
  "two React workspaces follow the Rust log without navigation",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { writeFileSync, readFileSync, existsSync } = await import("node:fs");
    const { mac, phone, config, startRelay, cleanup } = fixture(t);
    const server = await startRelay();
    config.url = server.url;
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const errors: string[] = [];
    async function open(folder: string) {
      writeFileSync(join(folder, "orbit-sync.json"), JSON.stringify(config));
      const engine = startWorkspaceEngine({
        databasePath: join(folder, "collection.anki2"),
        profile: "Replica",
      });
      const api = await listen(engine.call, false);
      cleanup.push(async () => {
        await page.close();
        engine.close();
        await engine.closed;
        await api.close();
      });
      const page = await browser.newPage();
      page.setDefaultTimeout(6000);
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (res) => {
        if (res.status() >= 400 && res.url().endsWith("/api")) errors.push(String(res.status()));
      });
      await page.goto(api.url);
      await page.locator(".queue button[aria-label=Default]").first().waitFor();
      return { engine, page };
    }
    const a = await open(mac),
      b = await open(phone);
    const input = b.page.getByRole("searchbox", { name: "Find deck" });
    await input.focus();
    const start = performance.now();
    await a.engine.call("createDeck", { name: "Astrophysics" });
    await b.page.locator('.queue button[aria-label="Astrophysics"]').first().waitFor();
    console.log("Local relay to visible peer deck, ms", Math.round(performance.now() - start));
    // Both workspaces own real React sessions. A watched file should arrive
    // without a manual sync or a refresh that loses the user's search focus.
    const target = join(phone, "collection.media", "live.txt");
    writeFileSync(join(mac, "collection.media", "live.txt"), "attachment");
    const deadline = Date.now() + 6000;
    while (!existsSync(target)) {
      assert(Date.now() < deadline, "attachment did not arrive");
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.equal(readFileSync(target, "utf8"), "attachment");
    assert(await input.evaluate((node) => node === document.activeElement));
    assert.deepEqual(errors, []);
  },
);
