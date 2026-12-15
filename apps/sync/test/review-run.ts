import { reconnectCycle, verifyDelivery, verifyReplay } from "./review-delivery.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { chromium } from "playwright-core";
import { reviewFixture, type ReviewMode } from "./review-fixture.ts";
import { verifyOfflineRestart } from "./review-restart.ts";
import type { ReviewLibrary } from "./review-library.ts";
import { observeReviewTasks } from "./review-tasks.ts";
import { gradeTiming } from "./grade-timing.ts";

export async function runReview(
  t: TestContext,
  mode: ReviewMode,
  motion: boolean,
  turns: number,
  launch: number,
  library?: ReviewLibrary,
  reconnect = false,
) {
  const busy = mode === "catch-up" || mode === "grades";
  const fixture = await reviewFixture(t, mode, turns, library, reconnect);
  const { engine, cleanup, answers, api, release, backlog, network } = fixture;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  cleanup.push(() => browser.close());
  const page = await browser.newPage({
    reducedMotion: motion ? "no-preference" : "reduce",
    viewport: motion ? { width: 1100, height: 740 } : { width: 390, height: 790 },
  });
  page.setDefaultTimeout(6000);
  const errors: string[] = [],
    requests: string[] = [],
    failed: string[] = [];
  page.on("response", (r) => {
    if (r.status() >= 400)
      failed.push(
        r.url().endsWith("/api") ? r.request().postDataJSON().command : new URL(r.url()).pathname,
      );
  });
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (["warning", "error"].includes(msg.type())) errors.push(msg.text().slice(0, 140));
  });
  page.on("request", (req) => {
    if (req.url().endsWith("/api")) requests.push(req.postDataJSON().command);
  });
  await page.goto(api.url);
  assert.equal(new URL(page.url()).origin, new URL(api.url).origin);
  if (mode === "grades") {
    await page.locator('.queue button[aria-label="Default"]').first().click();
    await page.getByRole("button", { name: "Study deck", exact: true }).click();
  } else await page.getByRole("button", { name: "Start studying Default" }).click();
  const qa = page.frameLocator('main:not([inert]) iframe[title="Study card"]').locator("#qa");
  await qa.waitFor();
  await page
    .locator('.study-stage[data-rendered="question"] button[title="Show answer (Space)"]:enabled')
    .waitFor();
  assert.match(await page.title(), /Study/);
  const samples = [],
    seen = new Set<string>();
  const imageTimes: number[] = [];
  const cycle = mode === "storm" ? reconnectCycle(engine, network, page, turns) : undefined;

  try {
    const finishTasks = await observeReviewTasks(page);
    for (let i = 0; i < turns; i++) {
      if (cycle) await cycle(i);
      const question = (await qa.locator(".orbit-question").innerText()).trim();
      assert(question && !seen.has(question), question);
      seen.add(question);
      const reveal = performance.now();
      await page.keyboard.press("Space");
      await page
        .locator('.study-stage[data-rendered="answer"] button[aria-label="Easy"]:enabled')
        .waitFor();
      if (library?.rich) {
        // The answer button can be active before the browser decodes
        // the attachment. Check the image in the actual card iframe.
        const image = qa.locator(".orbit-answer img");
        await image.waitFor({ state: "visible" });
        await image.evaluate((img) => (img as HTMLImageElement).decode());
        imageTimes.push(performance.now() - reveal);
      }
      const answer = (await qa.locator(".orbit-answer").innerText()).trim();
      const expected = answers.get(question);
      assert.equal(answer, expected, question);
      if (i === 0) {
        if (process.env.ORBIT_REVIEW_PROOF && busy && launch === 1) {
          await qa.evaluate(async (el) => {
            await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished));
          });
          await page.screenshot({
            animations: "disabled",
            path: join(
              process.env.ORBIT_REVIEW_PROOF,
              "review-" + mode + "-" + (motion ? "desktop" : "narrow") + ".png",
            ),
          });
        }
        requests.length = 0;
        release();
      }
      const before = await engine.call("orbitLocalStatus", {});
      // A paired app can still be waiting for page one. Keep those
      // interactions in the overall report but separate them from
      // grades issued after the first remote changes became visible.
      const replaying = !!before && before.cursor > 0 && before.cursor < backlog;
      const sample = await gradeTiming(page, fixture.receipts);
      assert(sample && sample.feedback > 0);
      samples.push({ ...sample, replaying });
      const next = (await qa.locator(".orbit-question").innerText()).trim();
      assert(answers.has(next) && !seen.has(next), next);
    }
    // A short session could finish its grades and then wait for most
    // pages in verifyDelivery. Require keyboard activity through drain.
    const transfer = fixture.clock?.result();
    const longTasks = await finishTasks();
    // Sample before draining so a drop after the last grade cannot
    // qualify a run that saw no packet loss while studying.
    fixture.loss?.check();
    if (cycle) await cycle(turns);
    assert.equal(await page.locator("vite-error-overlay,nextjs-portal").count(), 0);
    assert.equal(requests.filter((c) => c === "gradeStudyCard").length, samples.length);
    assert.equal((await engine.call("library", {})).reviewed, samples.length);
    if (busy) {
      const minimum = transfer ? 1 : samples.length / 2;
      assert(samples.filter((s) => s.replaying).length >= minimum, "Too few grades during replay");
    }
    if (mode === "offline" || mode === "stalled")
      assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, samples.length);
    else if (mode === "local") assert.equal(await engine.call("orbitLocalStatus", {}), null);
    else await verifyDelivery(fixture, seen, mode === "grades");
    network?.check();
    for (const command of failed)
      assert(
        ["offline", "stalled", "lost-reply", "storm", "packet-loss"].includes(mode) &&
          ["orbitSyncStep", "orbitMediaStep"].includes(command),
        command,
      );
    const unexpected = errors.filter(
      (message) =>
        !(
          !busy &&
          failed.length &&
          message.startsWith("Failed to load resource: the server responded with a status of 400")
        ),
    );
    assert.deepEqual(unexpected, []);
    // Peer edits touch a later note or grades in a separate deck tree.
    // Nothing in this backlog should invalidate a grade's next face.
    assert.equal(requests.filter((c) => c === "studyQueue").length, 0);
    assert.equal(requests.filter((c) => c === "previewFace").length, 0);

    if (mode === "offline") {
      const next = (await qa.locator(".orbit-question").innerText()).trim();
      await page.close();
      await verifyOfflineRestart(fixture, browser, seen, next);
    } else if (busy) {
      await page.close();
      await verifyReplay(fixture, seen.size);
    }
    return { samples, imageTimes, longTasks, unavailable: failed.length, reconnect: transfer };
  } catch (e) {
    console.log(
      page.isClosed() ? "Review closed" : (await page.locator("body").innerText()).slice(0, 320),
      errors.slice(0, 3),
      requests.slice(-15),
    );
    throw e;
  } finally {
    release();
  }
}
