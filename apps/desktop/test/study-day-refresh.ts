import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";

const profile = await mkdtemp(join(tmpdir(), "orbit-day-refresh-"));
try {
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    // Empty profiles show the first-session card until a review exists.
    await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
    const now = Date.now();
    let requests = 0;
    let boundary = Math.floor(now / 1000) + 2;
    let fail = false;
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON().command !== "library") return route.continue();
      requests++;
      if (fail) return route.fulfill({ status: 503, json: { error: "Temporary test outage" } });
      const response = await route.fetch();
      const library = await response.json();
      assert.ok(library.nextDayAt > now / 1000, "Node supplies the scheduler cutoff");
      await route.fulfill({
        response,
        json: { ...library, nextDayAt: boundary, reviewed: requests },
      });
    });
    await page.clock.install({ time: now });
    await page.reload();
    const reviewed = page.locator(".study-metrics article").nth(1).locator("strong");
    await reviewed.getByText("1", { exact: true }).waitFor();
    boundary += 86400;
    await page.clock.fastForward(3000);
    await reviewed.getByText("2", { exact: true }).waitFor();
    await page.clock.fastForward(120000);
    assert.equal(requests, 2, "a future boundary does not poll the collection");

    // An updated preference replaces the pending timer. Failed refreshes retry once a minute.
    boundary = Math.floor((now + 125000) / 1000);
    await page.evaluate(() => window.dispatchEvent(new Event("orbit:refresh")));
    await reviewed.getByText("3", { exact: true }).waitFor();
    fail = true;
    await page.clock.fastForward(3000);
    await page.getByText("Temporary test outage", { exact: true }).waitFor();
    assert.equal(requests, 4);
    await page.clock.fastForward(10000);
    assert.equal(requests, 4, "failed refresh does not spin");
    fail = false;
    boundary += 86400;
    await page.clock.fastForward(60000);
    await reviewed.getByText("5", { exact: true }).waitFor();
    await page.getByText("Temporary test outage", { exact: true }).waitFor({ state: "hidden" });
    console.log("Study-day refresh, changed cutoff, retry, and updated totals verified.");
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
