import type { Page } from "playwright-core";

/** Scroll the actual virtual viewport; never treat mounted DOM rows as all results. */
export async function scrollBrowser(page: Page, edge: "start" | "end", total = 52) {
  const viewport = page.locator(".browser-table").locator("..");
  if (edge === "end") {
    const loaded = page.locator("[data-loaded-rows]");
    for (;;) {
      const before = Number(await loaded.getAttribute("data-loaded-rows"));
      if (before >= total) break;
      // A measurement or focus restoration can move the virtual viewport
      // after a sort. Stay at the edge until the next page actually arrives.
      await page.waitForFunction(
        (count) => {
          const grid = document.querySelector("[data-loaded-rows]");
          if (Number(grid?.getAttribute("data-loaded-rows")) > count) return true;
          const scroller = grid?.querySelector(".browser-table")?.parentElement;
          if (scroller) {
            // A sort can finish with the previous page already at its limit.
            // Re-enter the loading zone so Chromium emits a fresh scroll event.
            const end = scroller.scrollHeight - scroller.clientHeight;
            scroller.scrollTop = scroller.scrollTop >= end - 1 ? Math.max(0, end - 8) : end;
          }
          return false;
        },
        before,
        { polling: 100 },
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
