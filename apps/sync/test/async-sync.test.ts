import { browserTest, reactPage } from "./react-page.ts";
import assert from "node:assert/strict";
import test from "node:test";
import type {} from "../../web/test/async-sync.tsx";

for (const compiler of [false, true]) {
  test(
    "React Suspense, transition and background sync with compiler " + compiler,
    browserTest,
    async (t) => {
      const page = await reactPage(t, "./async-sync.tsx", compiler);
      const visible = (label: string) => page.getByText(label, { exact: true }).waitFor();
      const click = (label: string) => page.getByText(label, { exact: true }).click();
      await visible("Reading");
      await page.evaluate(() => window.asyncSync.retry(0));
      assert.deepEqual(await page.evaluate(() => window.asyncSync.reads()), [1, 0]);
      await page.evaluate(() => window.asyncSync.first());
      await visible("First");
      await click("Next");
      await visible("Opening");
      await page.evaluate(() => window.asyncSync.retry(1));
      assert.deepEqual(await page.evaluate(() => window.asyncSync.reads()), [1, 1]);
      assert.equal(await page.locator("output").textContent(), "First");
      assert.equal(await page.locator("aside").count(), 0);
      await page.evaluate(() => window.asyncSync.second());
      await visible("Second");
      await page.evaluate(() => window.asyncSync.install());
      await page.locator('output[data-file="1"]').waitFor();
      await click("Save");
      await visible("Saving");
      await page.evaluate(() => window.asyncSync.refresh());
      assert.equal(await page.locator("output").textContent(), "Second");
      assert.equal(await page.locator("aside").count(), 0);
      await page.evaluate(() => window.asyncSync.finish());
      await visible("Updated");
      await page.evaluate(() => window.asyncSync.save());
      await visible("Save");
      assert.equal(await page.locator("output").getAttribute("data-file"), "1");
      assert.deepEqual(await page.evaluate(() => window.asyncSync.reads()), [1, 2]);
    },
  );
}
