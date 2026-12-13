import type { Page, Locator } from "playwright-core";
import { scrollBrowser } from "./scroll-browser.ts";

/** Traverse rendered windows, retaining stable IDs rather than DOM positions. */
export function rangeScroll(page: Page, rows: Locator) {
  const viewport = page.locator(".browser-table").locator("..");
  const settle = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  async function start() {
    await viewport.evaluate((el) => {
      el.scrollTop = 0;
    });
    await settle();
  }
  async function next() {
    const before = Number(
      await page.locator("[data-loaded-rows]").getAttribute("data-loaded-rows"),
    );
    const atEnd = await viewport.evaluate((el) => {
      const old = el.scrollTop;
      el.scrollTop += Math.max(32, el.clientHeight / 2);
      return el.scrollTop === old;
    });
    await settle();
    if (!atEnd) return true;
    const loading = page.getByRole("status", { name: "Loading more", exact: true });
    if (await loading.count()) {
      await page.waitForFunction(
        (count) =>
          Number(document.querySelector("[data-loaded-rows]")?.getAttribute("data-loaded-rows")) >
          count,
        before,
      );
      return true;
    }
    return (
      Number(await page.locator("[data-loaded-rows]").getAttribute("data-loaded-rows")) > before
    );
  }
  async function read(checked: boolean) {
    const first = page.getByRole("button", { name: "First result", exact: true });
    if (await first.isEnabled()) await first.click();
    await page.getByText(/^Result 1 of [\d,]+$/).waitFor();
    const drawer = page.getByRole("dialog");
    if (await drawer.count()) {
      await drawer.getByRole("button", { name: "Close details", exact: true }).click();
      await drawer.waitFor({ state: "hidden" });
    }
    const summary = await page.getByText(/^\d[\d,]* matching (cards|notes)$/).innerText();
    const total = Number(summary.split(" ")[0].replaceAll(",", ""));
    try {
      await scrollBrowser(page, "end", total);
    } catch (error) {
      console.error(await page.locator("body").innerText());
      console.error(
        await viewport.evaluate((el) => ({
          height: el.clientHeight,
          scroll: el.scrollTop,
          content: el.scrollHeight,
          loaded: el.querySelector("[data-loaded-rows]")?.getAttribute("data-loaded-rows"),
        })),
      );
      throw error;
    }
    await start();
    const ids = new Set<number>();
    do {
      for (const id of await rows.evaluateAll(
        (els, checked) =>
          els
            .filter(
              (el) =>
                !checked ||
                el.querySelector("[role=checkbox]")?.getAttribute("aria-checked") === "true",
            )
            .map((el) => Number(el.getAttribute("data-browser-row"))),
        checked,
      ))
        ids.add(id);
    } while (await next());
    return [...ids];
  }
  async function row(id: number) {
    await start();
    const target = rows.and(page.locator(`[data-browser-row="${id}"]`));
    while ((await target.count()) === 0) {
      if (!(await next())) throw Error(`Result ${id} missing during scroll`);
    }
    await target.scrollIntoViewIfNeeded();
    return target;
  }
  return { read, row };
}
