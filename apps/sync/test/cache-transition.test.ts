import assert from "node:assert/strict";
import test from "node:test";
import type {} from "../../web/test/cache-transition.tsx";

test(
  "React keeps the visible page during a transition and releases retired profiles",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { bundle } = await import("../../web/test/bundle.ts");
    const code = await bundle("./cache-transition.tsx", true);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(4500);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addScriptTag({ content: code });
    assert.deepEqual(errors, []);
    const session = await page.context().newCDPSession(page);
    const collect = async () => {
      await session.send("HeapProfiler.collectGarbage");
      return page.evaluate(() => window.probe.stats());
    };
    for (let id = 1; id <= 12; id++) {
      await page.evaluate((id) => window.probe.profile(id), id);
      await page.evaluate((id) => window.probe.burst(id), id);
      await page.locator('section[data-pending="true"]').waitFor();
      assert.equal(await page.locator("output").textContent(), id + "/0");
      const waiting = await collect();
      // One mounted page outside the 16 most recent keys. The final read
      // is still waiting and has not allocated its result.
      assert.equal(waiting.live, 17);
      assert(waiting.retained <= 16);
      if (id % 2) continue;
      await page.evaluate(() => window.probe.finish());
      await page.locator('section[data-pending="false"]').waitFor();
      assert.equal(await page.locator("output").textContent(), id + "/128");
      const settled = await collect();
      t.diagnostic(JSON.stringify({ id, waiting, settled }));
      assert.equal(settled.live, 16);
      assert(settled.retained <= 17);
    }
    // The first route still has its original handle in navigation
    // history, even though its snapshot left the cache. Returning to
    // it must start one fresh local read and render the new result.
    await page.evaluate(() => window.probe.back());
    await page.locator("output").getByText("12/0", { exact: true }).waitFor();
    await page.evaluate(() => window.probe.close());
    const closed = await collect();
    t.diagnostic(JSON.stringify({ closed }));
    assert.equal(closed.total, 12 * 129 + 1);
    assert.equal(closed.live, 0);
    assert.equal(closed.retained, 0);
    assert.deepEqual(errors, []);
  },
);
