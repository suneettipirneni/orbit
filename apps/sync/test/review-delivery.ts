import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { assertConverged } from "./convergence.ts";
import type { Page } from "playwright-core";
import type { reviewFixture } from "./review-fixture.ts";

type Fixture = Awaited<ReturnType<typeof reviewFixture>>;

async function waitForDelivery(
  engine: Fixture["engine"],
  turns: number,
  deadline = AbortSignal.timeout(30000),
) {
  let status = await engine.call("orbitLocalStatus", {});
  while (status && (status.pending || status.cursor < turns)) {
    await sleep(50, undefined, { signal: deadline });
    status = await engine.call("orbitLocalStatus", {});
  }
  assert.equal(status?.cursor, turns);
  assert.equal(status?.conflicts, 0);
}

// Cut the relay repeatedly while keeping the same study session alive.
// Count grades instead of milliseconds so even a slow runner exercises
// both sides of every outage. All boundaries fall between timed presses.
//
//  |--- offline ---|--- online ---|--- offline ---| ...
//  cut             check outbox   check cursor
//                  wake x 8       cut again
export function reconnectCycle(
  engine: Fixture["engine"],
  network: Fixture["network"],
  page: Page,
  turns: number,
) {
  assert(network, "Reconnect trials require a relay proxy");
  const period = Math.ceil(turns / 4);
  const offline = Math.ceil(period / 2);
  let cut = 0;
  return async (completed: number) => {
    if (completed === Math.min(cut + offline, turns)) {
      const status = await engine.call("orbitLocalStatus", {});
      assert.equal(status?.cursor, cut);
      assert.equal(status?.pending, completed - cut);
      network.setOnline(true);
      await page.evaluate(() => {
        for (let i = 0; i < 8; i++) window.dispatchEvent(new Event("online"));
      });
    }
    if (completed < turns && completed % period === 0) {
      // Prove each recovery succeeded independently. A single final
      // drain would hide a client that ignored the first three wakes.
      await waitForDelivery(engine, completed);
      cut = completed;
      network.setOnline(false);
      await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    }
  };
}

// A responsive screen alone cannot prove that uploads kept running.
// Wait outside the timed section, then read with the other credential.
// The second scheduler must show one Easy answer per distinct card.
export async function verifyDelivery(
  fixture: Fixture,
  seen: Set<string>,
  replayingGrades: boolean,
) {
  fixture.finishTiming();
  const peer = fixture.openPeer();
  const cursor = fixture.backlog + seen.size;
  // The lossy link stays active while queued pages drain. Allow time
  // for TCP retries here without changing the client's request timeout.
  const deadline = AbortSignal.timeout(fixture.loss ? 180000 : 30000);
  await waitForDelivery(fixture.engine, cursor, deadline);
  while (peer.status().cursor < cursor) {
    const result = await peer.step(false, deadline);
    assert(result.changed);
    assert.equal(result.conflicts, 0);
  }
  // Keep orphaned rows in the result so a broken card reference fails the test.
  // Bound the result shipped across the JS bridge. Seed history ends
  // a week ago, before both the two-day backlog and today's keypresses.
  // Check the total too so losing old rows cannot make this pass.
  if (fixture.library) {
    assert.deepEqual(
      peer.db.query("SELECT count(*) FROM revlog WHERE id<=?", [fixture.library.historyEnd]),
      [[1000000]],
    );
  }
  const prompts = peer.db.query(
    "SELECT n.flds, r.ease FROM revlog r LEFT JOIN cards c ON c.id=r.cid LEFT JOIN notes n ON n.id=c.nid WHERE r.id>?",
    [fixture.library?.historyEnd ?? 0],
  );
  assert.equal(prompts.length, seen.size + (replayingGrades ? fixture.backlog : 0));
  const remaining = new Set(seen);
  for (const [fields, ease] of prompts) {
    const prompt = String(fields).split("\x1f")[0];
    // Historical Good answers belong to the imported deck. The fixture
    // verifies them separately by card ID after reopening the reviewer.
    if (replayingGrades && ease === 3 && prompt.startsWith("Planet ")) continue;
    assert.equal(ease, 4);
    assert(remaining.delete(prompt), "Duplicate or unexpected grade for " + prompt);
  }
  assert.equal(remaining.size, 0);
}

// A matching cursor only proves receipt. Check schedules, reviews,
// contents and version history after the browser releases the owner.
export async function verifyReplay(fixture: Fixture, turns: number) {
  const reviewer = await fixture.reopenReviewer();
  assertConverged([reviewer, fixture.openPeer()], fixture.backlog + turns);
}
