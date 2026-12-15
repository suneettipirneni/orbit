import assert from "node:assert/strict";
import test from "node:test";
import type {} from "../../web/test/async-sync.tsx";

for (const compiler of [false, true]) {
  test(
    "React Suspense, transition and background sync with compiler " + compiler,
    { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
    async (t) => {
      const { chromium } = await import("playwright-core");
      const { bundle } = await import("../../web/test/bundle.ts");
      const code = await bundle("./async-sync.tsx", compiler);
      const browser = await chromium.launch({ channel: "chrome", headless: true });
      t.after(() => browser.close());
      const page = await browser.newPage();
      page.setDefaultTimeout(4000);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addScriptTag({ content: code });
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
      assert.deepEqual(errors, []);
    },
  );
}
