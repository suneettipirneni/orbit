import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { seedHourlyReviews } from "../../../packages/collection/test/fixtures/hourly-reviews.ts";
import { chooseOption } from "./choose-option.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-hourly-window-"));
try {
  const { entries, cutoff } = seedHourlyReviews(join(profile, "User 1", "collection.anki2"));
  const expected = (days: number, scoped: boolean) =>
    entries.filter(
      (e) => e.kind < 3 && (!days || e.id >= cutoff - days * 86400000) && (!scoped || e.scoped),
    );
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    const hourly = page.getByRole("tab", { name: "Hourly reviews" });
    await hourly.click();
    const panel = page.getByRole("region", { name: "Hourly reviews", exact: true });
    const period = panel.getByRole("combobox", { name: "Hourly review period" });
    const display = panel.getByRole("button", { name: "Show hourly table" });
    const table = panel.getByRole("table", { name: "Reviews by local hour" });
    const chart = panel.getByRole("figure", { name: "Review volume and accuracy by hour" });
    const total = (days: number, scoped: boolean) =>
      panel.getByText(expected(days, scoped).length + " reviews", { exact: true });
    await total(30, false).waitFor();
    await chart.waitFor();
    assert.ok((await chart.locator(".recharts-line-dot").count()) > 0);
    async function capture(filename: string) {
      const dir = process.env.ORBIT_SCREENSHOT_DIR;
      if (!dir) return;
      await mkdir(dir, { recursive: true });
      await page.locator(".review-details").scrollIntoViewIfNeeded();
      await page.screenshot({
        path: join(dir, filename + ".png"),
        scale: "css",
        animations: "disabled",
      });
    }
    await capture("hourly-desktop");
    await chooseOption(period, { label: "All time" });
    await total(0, false).waitFor();
    await display.click();
    assert.equal(await table.getByRole("row").count(), 25);
    await chooseOption(page.getByLabel("Deck scope"), { label: "Natural history" });
    await total(0, true).waitFor();
    await table.waitFor();
    await chooseOption(page.getByLabel("Date range"), "7");
    await total(7, true).waitFor();
    await table.waitFor();
    await display.click();
    await chart.waitFor();
    await page.setViewportSize({ width: 320, height: 700 });
    await hourly.scrollIntoViewIfNeeded();
    assert.ok(
      await page.locator(".review-details").evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        const elements = el.querySelectorAll('[role="tab"], figure, header p, header button');
        return (
          el.scrollLeft === 0 &&
          Array.from(elements).every((item) => {
            const rect = item.getBoundingClientRect();
            return rect.left >= bounds.left && rect.right <= bounds.right;
          })
        );
      }),
      "Every tab, the chart and its controls must remain visible at 320px",
    );
    assert.ok(
      await page.locator(".statistics").evaluate((el) => el.scrollWidth <= el.clientWidth),
      "Statistics toolbar and content fit at 320px",
    );
    await capture("hourly-320");
    assert.ok(
      await page.locator(".statistics .workspace-path").evaluate((header) => {
        const rect = header.getBoundingClientRect();
        for (const button of document.querySelectorAll(".review-calendar button")) {
          const day = button.getBoundingClientRect();
          const y = (Math.max(rect.top, day.top) + Math.min(rect.bottom, day.bottom)) / 2;
          if (
            day.bottom > rect.top &&
            day.top < rect.bottom &&
            !header.contains(document.elementFromPoint(day.left + day.width / 2, y))
          )
            return false;
        }
        return true;
      }),
      "Calendar days scroll underneath the sticky workspace header",
    );
    await display.click();
    await table.waitFor();
    assert.ok(
      await table.evaluate((el) => {
        const bounds = el.closest("section")!.getBoundingClientRect();
        return el.getBoundingClientRect().right <= bounds.right;
      }),
      "All four hourly columns fit in the compact panel",
    );
    await capture("hourly-table-320");
    const counts = await table
      .locator("tbody tr")
      .evaluateAll((rows) => rows.map((row) => Number(row.querySelector("td")!.textContent)));
    assert.equal(
      counts.reduce((a, b) => a + b, 0),
      expected(7, true).length,
    );
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await chooseOption(page.getByLabel("Deck scope"), { label: "Archive" });
    await panel.getByRole("status").filter({ hasText: "No learning" }).waitFor();
    console.log(
      "Packaged hourly graph, exact table, period and deck changes, empty state and 320px layout passed.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
