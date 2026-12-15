import assert from "node:assert/strict";
import test from "node:test";
import type {} from "../../web/test/sync-queries.tsx";

test(
  "compiled sync hooks share local snapshots and ignore dismissed reads",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { bundle } = await import("../../web/test/bundle.ts");
    const code = await bundle("./sync-queries.tsx", true);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(3500);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addScriptTag({ content: code });
    await page.locator('output[data-ready="true"]').waitFor();
    const stats = () => page.evaluate(() => window.syncQueries.stats());
    assert.deepEqual(await stats(), { reads: 0, checks: 1 });
    const open = () => page.getByText("Open", { exact: true }).click();
    await open();
    await page.evaluate(() => window.syncQueries.reject());
    await page.locator('aside:text-is("failed")').waitFor();
    await page.evaluate(() => window.syncQueries.retry());
    await open();
    await page.getByText("Close", { exact: true }).click();
    await page.evaluate(() => window.syncQueries.finish("late"));
    assert.equal(await page.locator("aside").textContent(), "closed");
    await open();
    await page.locator('aside:text-is("late")').waitFor();
    await page.evaluate(() => window.syncQueries.peer("peer"));
    await page.locator('output:text-is("peer")').waitFor();
    await page.locator('aside:text-is("peer")').waitFor();
    assert.deepEqual(await stats(), { reads: 4, checks: 1 });
    await page.evaluate(() => window.syncQueries.install());
    await page.locator('output[data-revision="1"][data-ready="true"]').waitFor();
    assert.deepEqual(await stats(), { reads: 4, checks: 2 });
    // The visible query keeps updating after dismissal. The menu reads
    // once on reopen and must not flash the previous snapshot first.
    await page.getByText("Close", { exact: true }).click();
    await page.locator('aside:text-is("closed")').waitFor();
    await page.evaluate(() => window.syncQueries.change("newer"));
    await page.locator('output:text-is("newer")').waitFor();
    assert.equal((await stats()).reads, 4);
    await open();
    assert.equal((await stats()).reads, 5);
    assert.equal(await page.locator("aside").textContent(), "closed");
    await page.evaluate(() => window.syncQueries.finish("newer"));
    await page.locator('aside:text-is("newer")').waitFor();
    assert.deepEqual(errors, []);
  },
);
