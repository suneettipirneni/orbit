import assert from "node:assert/strict";
import type { Page } from "playwright-core";
type Spec = [string, number, number, number];
export async function checkType(page: Page, specs: Spec[]) {
  for (const [selector, size, leading, weight] of specs) {
    const item = page.locator(selector).first();
    await item.waitFor();
    const actual = await item.evaluate((el) => {
      const s = getComputedStyle(el);
      return [parseFloat(s.fontSize), parseFloat(s.lineHeight), Number(s.fontWeight)];
    });
    assert.deepEqual(actual, [size, leading, weight], selector + " size / line height / weight");
  }
}
