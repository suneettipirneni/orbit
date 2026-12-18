import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import type { Browser } from "playwright-core";
import { verifyDelivery, verifyReplay } from "./review-delivery.ts";
import type { reviewFixture } from "./review-fixture.ts";

// The first page is gone. A new browser context cannot recover the
// previous React tree, and a new owner cannot reuse the old scheduler.
//
//   offline grades -> close both -> reopen while still offline
//                                          |
//   peer verifies every answer <- reconnect with next answer revealed
//
// Keep this outside the timing samples. A quick transition to the next
// question would mean little if reopening repeated a card or lost a grade.
export async function verifyOfflineRestart(
  fixture: Awaited<ReturnType<typeof reviewFixture>>,
  browser: Browser,
  seen: Set<string>,
  next: string,
) {
  const { baseline, saved } = await fixture.restartOwner();
  assert(baseline);
  assert.equal(baseline.packets, 0);
  assert.equal(saved.packets, seen.size);
  assert(saved.bodyBytes > 0);
  const growthBytes = saved.database + saved.wal - baseline.database - baseline.wal;
  console.log(JSON.stringify({ offlineGrades: seen.size, baseline, saved, growthBytes }));
  const { engine, api, answers } = fixture;
  const status = await engine.call("orbitLocalStatus", {});
  assert.equal(status?.cursor, 0);
  assert.equal(status?.pending, seen.size);
  assert.equal((await engine.call("library", {})).reviewed, seen.size);

  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(6000);
  await page.goto(api.url);
  await page.getByRole("button", { name: "Start studying Default" }).click();
  const qa = activeStudyFrame(page).locator("#qa");
  assert.equal((await qa.locator(".orbit-question").innerText()).trim(), next);
  await revealStudyAnswer(page);
  const answer = qa.locator(".orbit-answer");
  assert.equal((await answer.innerText()).trim(), answers.get(next));

  // No manual push or sync step on the returning device. Its usual
  // online listener should drain the durable queue without losing the
  // answer the user has just revealed.
  await fixture.restoreRelay();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await verifyDelivery(fixture, seen, false);
  assert.equal((await answer.innerText()).trim(), answers.get(next));
  assert.equal((await engine.call("library", {})).reviewed, seen.size);

  // Being able to see an answer is insufficient if the original turn
  // became stale. Grade it through the UI and verify its own receipt
  // separately from the timed samples collected before the restart.
  const gradeReply = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api") &&
      response.request().postDataJSON().command === "gradeStudyCard",
  );
  await page.getByRole("button", { name: "Easy", exact: true }).click();
  assert((await gradeReply).ok());
  const resumed = new Set([...seen, next]);
  assert.equal((await engine.call("library", {})).reviewed, resumed.size);
  await verifyDelivery(fixture, resumed, false);
  assert.deepEqual(errors, []);
  await page.close();
  await verifyReplay(fixture, resumed.size);
}
