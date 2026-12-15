import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import type { Page } from "playwright-core";
import type { reviewFixture } from "./review-fixture.ts";

type Fixture = Awaited<ReturnType<typeof reviewFixture>>;

async function waitForDelivery(
  engine: Fixture["engine"],
  turns: number,
  deadline = AbortSignal.timeout(30000),
) {
  let status = await engine.call("orbitLocalStatus", {});
  while (status?.pending) {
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
  engine: Fixture["engine"],
  peer: ReturnType<Fixture["openPeer"]>,
  seen: Set<string>,
) {
  const turns = seen.size;
  const deadline = AbortSignal.timeout(30000);
  await waitForDelivery(engine, turns, deadline);
  while (peer.status().cursor < turns) {
    const result = await peer.step(false, deadline);
    assert(result.changed);
    assert.equal(result.conflicts, 0);
  }
  // Keep orphaned rows in the result so a broken card reference fails the test.
  const prompts = peer.db.query(
    "SELECT n.flds, r.ease FROM revlog r LEFT JOIN cards c ON c.id=r.cid LEFT JOIN notes n ON n.id=c.nid",
  );
  assert.equal(prompts.length, turns);
  const remaining = new Set(seen);
  for (const [fields, ease] of prompts) {
    const prompt = String(fields).split("\x1f")[0];
    assert.equal(ease, 4);
    assert(remaining.delete(prompt), "Duplicate or unexpected grade for " + prompt);
  }
}
