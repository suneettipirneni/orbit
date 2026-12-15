import assert from "node:assert/strict";
import test from "node:test";
import { observeReviewTasks } from "./review-tasks.ts";

// A broken observer would make the benchmark look perfect. Include a
// known main thread stall on a blank page, outside any measured run.
test(
  "the review observer sees a deliberate browser stall and excludes past tasks",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 15000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.goto("data:text/html,<title>Observer test</title>");
    const finish = await observeReviewTasks(page);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          setTimeout(() => {
            const until = performance.now() + 80;
            while (performance.now() < until) {
              // Intentionally prevent a paint for longer than 50 ms.
            }
            setTimeout(resolve, 0);
          }, 0);
        }),
    );
    assert((await finish()).some((ms) => ms >= 70));
    const next = await observeReviewTasks(page);
    assert.deepEqual(await next(), []);
  },
);
