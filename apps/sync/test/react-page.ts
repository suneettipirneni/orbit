import type { TestContext } from "node:test";
import assert from "node:assert/strict";

export const browserTest = { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 };
export async function reactPage(t: TestContext, entry: string, compiler = true) {
  const { chromium } = await import("playwright-core");
  const { bundle } = await import("../../web/test/bundle.ts");
  const code = await bundle(entry, compiler);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.addScriptTag({ content: code });
  return page;
}
