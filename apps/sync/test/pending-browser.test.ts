import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openPage, fixture } from "./fixture.ts";

test(
  "a web deck save and a grade remain visible during a hung first sync",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 35000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { mac, phone, config, startRelay, cleanup, connect } = fixture(t);
    config.url = (await startRelay()).url;
    const peer = connect(phone);
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Browser",
    });
    const api = await listen(engine.call, false);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    let resume!: () => void;
    const stalled = new Promise<void>((resolve) => {
      resume = resolve;
    });
    cleanup.push(async () => {
      resume();
      await browser.close();
      engine.close();
      await engine.closed;
      await api.close();
    });
    const page = await openPage(cleanup, browser, { reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(6000);
    let sends = 0;
    // Hold only the collection exchange. Real local commands and the
    // independent attachment channel must remain usable for the whole test.
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "orbitSyncStep" && ++sends === 1)
        await stalled;
      await route.continue();
    });
    await page.goto(api.url);
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await button("New deck").click();
    await page.getByPlaceholder("Deck name").fill("Biology");
    await button("Create deck").click();
    await page.locator('.queue button[aria-label="Biology"]').first().waitFor();
    const notice = page.getByRole("status").filter({ hasText: "saved on this device" });
    assert.equal(await notice.count(), 0);
    const search = page.getByRole("searchbox", { name: "Find deck" });
    await search.focus();
    await notice.filter({ hasText: "One change" }).waitFor({ timeout: 14000 });
    assert(await search.evaluate((node) => document.activeElement === node));
    assert.equal(sends, 1);
    await page.locator('.queue button[aria-label="Default"]').first().click();
    await button("Study deck").click();
    // A button alone does not prove the card is usable while sync is
    // stuck. Check both rendered faces before grading and the next
    // prompt afterward. A timeout now names the exact missing step.
    const frame = activeStudyFrame(page);
    const face = (text: string) => frame.getByText(text, { exact: true }).waitFor();
    await face("Closest star to Earth?");
    await revealStudyAnswer(page);
    await face("The Sun");
    await button("Easy").click();
    await face("Largest planet?");
    await button("End session").click();
    await button("Back to library").click();
    await notice.filter({ hasText: "2 changes" }).waitFor();
    assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 2);
    assert.equal(sends, 1);
    await search.focus();
    resume();
    await notice.waitFor({ state: "detached" });
    assert(await search.evaluate((node) => document.activeElement === node));
    assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 0);
    await peer.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE name='Biology'"), [["Biology"]]);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    assert.deepEqual(errors, []);
  },
);
