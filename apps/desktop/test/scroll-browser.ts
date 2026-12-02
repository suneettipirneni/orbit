import type { Page } from "playwright-core";

/** Scroll the actual virtual viewport; never treat mounted DOM rows as all results. */
export async function scrollBrowser(page: Page, edge: "start" | "end", total = 52) {
  const viewport = page.locator(".browser-table").locator("..");
  if (edge === "end") {
    while (
      Number(await page.locator("[data-loaded-rows]").getAttribute("data-loaded-rows")) < total
    ) {
      const before = Number(
        await page.locator("[data-loaded-rows]").getAttribute("data-loaded-rows"),
      );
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
