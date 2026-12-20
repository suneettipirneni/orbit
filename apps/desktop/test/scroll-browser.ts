import type { Page } from "playwright-core";

/** Scroll the actual virtual viewport; never treat mounted DOM rows as all results. */
export async function scrollBrowser(page: Page, edge: "start" | "end", total = 52) {
  const viewport = page.locator(".browser-table").locator("..");
  if (edge === "end") {
    const loaded = page.locator("[data-loaded-rows]");
    for (;;) {
      // The last page can arrive between two Playwright calls. Compare
      // and wait against the same snapshot, even if it arrives mid-scroll.
      const before = Number(await loaded.getAttribute("data-loaded-rows"));
      if (before >= total) break;
      await viewport.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await page.waitForFunction(
        (count) =>
          Number(document.querySelector("[data-loaded-rows]")?.getAttribute("data-loaded-rows")) >
          count,
        before,
      );
    }
  }
  await viewport.evaluate((el, edge) => {
    el.scrollTop = edge === "start" ? 0 : el.scrollHeight;
  }, edge);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}
