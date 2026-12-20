import { browserTest, reactPage } from "./react-page.ts";
import assert from "node:assert/strict";
import test from "node:test";
import type {} from "../../web/test/sync-queries.tsx";

test(
  "compiled sync hooks share local snapshots and ignore dismissed reads",
  browserTest,
  async (t) => {
    const page = await reactPage(t, "./sync-queries.tsx");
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
  },
);
