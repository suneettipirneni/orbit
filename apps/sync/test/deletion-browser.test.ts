import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { listen } from "../../api/src/server.ts";
import { fixture } from "./fixture.ts";

test(
  "React keeps the revealed face but finishes a remotely deleted deck without grading Default",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    const peer = connect(phone);
    const local = connect(mac);
    const { id } = libraryCommands(peer.db, "Study").createDeck({ name: "Stars" });
    const [[cid]] = peer.db.query("SELECT id FROM cards ORDER BY due LIMIT 1");
    peer.db.invoke("SetDeck", { cardIds: [cid], deckId: id });
    const push = () => peer.step(false, AbortSignal.timeout(5000));
    await push();
    await local.step(false, AbortSignal.timeout(5000));
    local.db.close();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Browser",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(6000);
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400 && response.url().endsWith("/api"))
        failures.push(response.request().postDataJSON().command);
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.goto(api.url);
    await page.locator(".queue button[aria-label=Stars]").first().click();
    await button("Study deck").click();
    await button("Show answer").click();
    const face = page
      .frameLocator('iframe[title="Study card"]')
      .getByText("The Sun", { exact: true });
    await face.waitFor();
    await button("Easy").waitFor();
    peer.db.invoke("RemoveDecks", { dids: [id] });
    await push();
    await button("Finish review").waitFor();
    assert(await face.isVisible());
    assert.equal(await button("Easy").count(), 0);
    await page.keyboard.press("4");
    await button("Finish review").click();
    await button("Back to library").click();
    await page.locator(".queue button[aria-label=Default]").first().waitFor();
    assert.equal(await page.locator(".queue button[aria-label=Stars]").count(), 0);
    await button("Close details").click();
    await button("Start studying Default").click();
    await page
      .frameLocator('iframe[title="Study card"]')
      .getByText("Largest planet?", { exact: true })
      .waitFor();
    assert.equal((await engine.call("library", {})).reviewed, 0);
    assert.deepEqual(failures, []);
  },
);
