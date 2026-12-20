import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { openPage, answer, fixture } from "./fixture.ts";

test(
  "an open review comparison follows an arriving second step with the same conflict count",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { mac, phone, connect, config, cleanup, startRelay } = fixture(t);
    config.url = (await startRelay()).url;
    const a = connect(mac),
      b = connect(phone);
    const [[cid]] = a.db.query("SELECT id FROM cards ORDER BY due LIMIT 1");
    const now = Date.now() - 3000;
    const signal = () => AbortSignal.timeout(5000);
    answer(a.db, cid, "EASY", now, 900);
    answer(b.db, cid, "AGAIN", now + 1000, 1400);
    await a.step(false, signal());
    // Drop the phone's response. It can still answer from its provisional
    // schedule while the Mac compares the first rejected grade.
    await b.exchange(signal());
    await a.step(false, signal());
    assert.equal(a.status().conflicts, 1);
    a.db.close();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Review",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, { viewport: { width: 390, height: 800 } });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (["warning", "error"].includes(msg.type())) errors.push(msg.text().slice(0, 140));
    });
    page.setDefaultTimeout(6000);
    await page.goto(api.url);
    assert.equal(new URL(page.url()).origin, new URL(api.url).origin);
    await page.getByRole("button", { name: "Compare changes" }).click();
    const dialog = page.getByRole("dialog", { name: "Compare changes" });
    await dialog.getByText(/^Again ·/).waitFor();
    answer(b.db, cid, "GOOD", now + 2000, 2000);
    await b.step(false, signal());
    await dialog.getByText(/1\. Again ·.*2\. Good ·/s).waitFor();
    await dialog.getByText(/^Easy ·/).waitFor();
    await dialog.getByText(/these 2 answers/).waitFor();
    assert.equal(await dialog.locator("section").count(), 1);
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    // React assigns inline transition names to late Suspense reveals.
    // The library's chart must never paint above the comparison's buttons.
    const chart = page.locator(".study-outlook");
    await chart.waitFor({ state: "attached" });
    assert.equal(
      await chart.evaluate((el) => {
        const previous = el.style.viewTransitionName;
        el.style.viewTransitionName = "late-study-outlook";
        const name = getComputedStyle(el).viewTransitionName;
        el.style.viewTransitionName = previous;
        return name;
      }),
      "none",
    );
    if (process.env.ORBIT_REVIEW_PROOF) {
      for (const width of [390, 1100]) {
        await page.setViewportSize({ width, height: 800 });
        await page.screenshot({
          animations: "disabled",
          path: join(process.env.ORBIT_REVIEW_PROOF, "review-branch-" + width + ".png"),
        });
      }
    }
    // The inspector must offer the same decision without appending
    // provisional ratings to the student's live review log.
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await page
      .getByRole("button", { name: "Closest star to Earth?", exact: true })
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "Card info", exact: true }).click();
    const log = page.locator(".review-activity");
    await log.getByText("1 entry", { exact: true }).waitFor();
    await log.getByText(/Again → Good/).waitFor();
    await log.getByRole("button", { name: "Compare answers" }).click();
    const answers = page.getByRole("dialog", { name: "Compare answers" });
    await answers.getByText(/1\. Again ·.*2\. Good ·/s).waitFor();
    await answers.getByRole("button", { name: "Restore retained" }).click();
    await answers.getByText("All changes reviewed.").waitFor();
    await page.keyboard.press("Escape");
    await log.getByText("2 entries", { exact: true }).waitFor();
    assert.equal(await log.getByText(/Again → Good/).count(), 0);
    const deadline = Date.now() + 6000;
    while ((await engine.call("orbitLocalStatus", {}))?.pending) {
      assert(Date.now() < deadline, "timed out waiting for decision");
      await sleep(30);
    }
    await b.step(false, signal());
    assert.equal(b.status().conflicts, 0);
    assert.deepEqual(b.db.query("SELECT ease,time FROM revlog ORDER BY id"), [
      [1, 1400],
      [3, 2000],
    ]);
    assert.equal(await page.locator("vite-error-overlay").count(), 0);
    assert.deepEqual(errors, []);
  },
);
