import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { chromium } from "playwright-core";
import { reviewFixture, type ReviewMode } from "./review-fixture.ts";
import { gradeTiming } from "./grade-timing.ts";

export async function runReview(
  t: TestContext,
  mode: ReviewMode,
  motion: boolean,
  turns: number,
  launch: number,
) {
  const busy = mode === "catch-up" || mode === "grades";
  const { engine, cleanup, answers, api, release, backlog, network, openPeer } =
    await reviewFixture(t, mode, turns);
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
  const qa = page.frameLocator('iframe[title="Study card"]').locator("#qa");
  await qa.waitFor();
  await page
    .locator('.study-stage[data-rendered="question"] button[title="Show answer (Space)"]:enabled')
    .waitFor();
  assert.match(await page.title(), /Study/);
  const samples = [],
    seen = new Set<string>();
  let during = 0;
  try {
    for (let i = 0; i < turns; i++) {
      const question = (await qa.locator(".orbit-question").innerText()).trim();
      assert(question && !seen.has(question), question);
      seen.add(question);
      await page.keyboard.press("Space");
      await page
        .locator('.study-stage[data-rendered="answer"] button[aria-label="Easy"]:enabled')
        .waitFor();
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
      if (before && before.cursor > 0 && before.cursor < backlog) during++;
      const sample = await gradeTiming(page);
      assert(sample && sample.feedback > 0);
      samples.push(sample);
      const next = (await qa.locator(".orbit-question").innerText()).trim();
      assert(answers.has(next) && !seen.has(next), next);
    }
    assert.equal(await page.locator("vite-error-overlay,nextjs-portal").count(), 0);
    assert.equal(requests.filter((c) => c === "gradeStudyCard").length, samples.length);
    assert.equal((await engine.call("library", {})).reviewed, samples.length);
    if (busy) assert(during >= samples.length / 2);
    else if (mode === "offline" || mode === "stalled")
      assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, samples.length);
    else if (mode === "local") assert.equal(await engine.call("orbitLocalStatus", {}), null);
    else await verifyDelivery(engine, openPeer(), turns);
    network?.check();
    for (const command of failed)
      assert(
        ["offline", "stalled", "lost-reply"].includes(mode) &&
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

    return { samples, during, unavailable: failed.length };
  } catch (e) {
    console.log(
      (await page.locator("body").innerText()).slice(0, 320),
      errors.slice(0, 3),
      requests.slice(-15),
    );
    throw e;
  } finally {
    release();
  }
}

// A responsive screen alone cannot prove that uploads kept running.
// Wait outside the timed section, then read with the other credential.
// The second scheduler must show one Easy answer per distinct card.
type ReviewFixture = Awaited<ReturnType<typeof reviewFixture>>;
async function verifyDelivery(
  engine: ReviewFixture["engine"],
  peer: ReturnType<ReviewFixture["openPeer"]>,
  turns: number,
) {
  const deadline = AbortSignal.timeout(30000);
  let status = await engine.call("orbitLocalStatus", {});
  while (status?.pending) {
    await sleep(50, undefined, { signal: deadline });
    status = await engine.call("orbitLocalStatus", {});
  }
  assert.equal(status?.cursor, turns);
  assert.equal(status?.conflicts, 0);
  while (peer.status().cursor < turns) {
    const result = await peer.step(false, deadline);
    assert(result.changed);
    assert.equal(result.conflicts, 0);
  }
  assert.deepEqual(peer.db.query("SELECT count(*),count(DISTINCT cid),sum(ease=4) FROM revlog"), [
    [turns, turns, turns],
  ]);
}
