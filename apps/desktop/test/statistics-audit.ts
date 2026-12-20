import { rendererCoverage } from "./renderer-coverage.ts";
import type { StudyStatistics } from "@orbit/contracts";
import { chooseOption } from "./choose-option.ts";
import { verifyReviewSearch } from "./review-search-audit.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listen } from "@orbit/api";
import { startWorkspaceEngine } from "@orbit/collection";
import { root, python } from "@orbit/collection/test-engine";
import { chromium } from "playwright-core";

const directory = await mkdtemp(join(tmpdir(), "orbit-statistics-")),
  filename = join(directory, "collection.anki2");
execFileSync(python, [
  join(root, "apps/desktop/test/fixtures/statistics_collection.py"),
  filename,
  join(directory, "reference.json"),
]);
const [week, expected]: StudyStatistics[] = JSON.parse(
  await readFile(join(directory, "reference.json"), "utf8"),
);
const engine = startWorkspaceEngine({
  databasePath: filename,
  profile: "Web workspace",
  create: true,
});
try {
  const server = await listen(engine.call, false);
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1240, height: 820 } });
      await using _coverage = await rendererCoverage(page);
      await page.goto(server.url);
      // Hold the two independent reads. The previous screen should stay usable
      // while the module and report load, then only the chart should be pending.
      let releaseReport!: () => void, releaseForecast!: () => void;
      const reportGate = new Promise<void>((resolve) => (releaseReport = resolve));
      const forecastGate = new Promise<void>((resolve) => (releaseForecast = resolve));
      const reportStarted = page.waitForRequest(
        (r) =>
          r.url().endsWith("/api") &&
          r.postDataJSON().command === "statistics" &&
          r.postDataJSON().input.days === 30,
      );
      const forecastStarted = page.waitForRequest(
        (r) => r.url().endsWith("/api") && r.postDataJSON().command === "dueForecast",
      );
      await page.route("**/api", async (route) => {
        const { command, input } = route.request().postDataJSON();
        if (command === "statistics" && input.days === 30) await reportGate;
        if (command === "dueForecast") await forecastGate;
        await route.continue();
      });
      // A wall-clock threshold is sensitive to CI load. Count the synchronous
      // layout reads that blocked the first frame on an uncached axis instead.
      const finishMeasurement = await page.evaluateHandle(() => {
        const rect = Element.prototype.getBoundingClientRect;
        let reads = 0;
        Element.prototype.getBoundingClientRect = function () {
          if (this.id === "recharts_measurement_span") reads++;
          return rect.call(this);
        };
        return () => {
          Element.prototype.getBoundingClientRect = rect;
          return reads;
        };
      });
      await page.getByRole("button", { name: "Statistics", exact: true }).click();
      const [report] = await Promise.all([reportStarted, forecastStarted]);
      assert.equal(report.postDataJSON().input.includeForecast, false);
      await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
      assert.equal(await page.getByText("Loading statistics…").count(), 0);
      releaseReport();
      await page.getByRole("table", { name: "Daily reviews" }).waitFor();
      await page.getByRole("status", { name: "Loading due forecast" }).waitFor();
      releaseForecast();
      await page.getByLabel("Forecast period").waitFor();
      await page.unroute("**/api");
      const charts = page.locator(".statistics figure:has([data-slot=chart])");
      for (const chart of [charts.first(), charts.nth(1)]) {
        const plot = chart.getByRole("application");
        await plot.locator("path[data-series]").first().waitFor({ state: "attached" });
        await plot.focus();
        await plot.press("Home");
        const tooltip = plot.getByRole("tooltip");
        const first = await tooltip.innerText();
        await plot.press("ArrowRight");
        assert.notEqual(await tooltip.innerText(), first);
        await plot.press("Escape");
        await tooltip.waitFor({ state: "hidden" });
      }
      const reads = await finishMeasurement.evaluate((finish) => finish());
      assert.ok(reads < 10, "Unexpected chart text measurements: " + reads);
      await finishMeasurement.dispose();
      let historyReads = 0;
      page.on("request", (req) => {
        if (!req.url().endsWith("/api")) return;
        const { command, input } = req.postDataJSON();
        if (command === "statistics" && input.days === 30) historyReads++;
      });
      await page.getByRole("button", { name: "Deck library", exact: true }).click();
      await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
      const summary = page.getByRole("region", { name: "Today's collection totals" });
      const library = await engine.call("library", {});
      const available = library.decks
        .filter((deck) => deck.parentId === null)
        .reduce((total, deck) => total + deck.new + deck.learning + deck.review, 0);
      assert.equal(
        await summary.locator(".queue-ring strong").innerText(),
        available.toLocaleString("en-US"),
      );
      await summary.locator(".metric-reviewed .activity-sparkline").waitFor();
      await summary.locator(".metric-time .activity-sparkline").waitFor();
      const newForecast = page.waitForRequest(
        (req) => req.url().endsWith("/api") && req.postDataJSON().command === "dueForecast",
      );
      await page.getByRole("button", { name: "Statistics", exact: true }).click();
      await newForecast;
      await page.getByLabel("Forecast period").waitFor();
      await page.getByRole("table", { name: "Daily reviews" }).waitFor();
      assert.equal(historyReads, 0, "An unchanged report should reuse the previous history");
      const scope = page.getByLabel("Deck scope");
      await chooseOption(scope, { label: "Astronomy" });
      const count = expected.history.reduce((a, d) => a + d.answers.reduce((x, y) => x + y), 0);
      await page
        .getByRole("button", { name: "Reviews " + count.toLocaleString("en-US"), exact: true })
        .waitFor();
      const metric = page.getByRole("button", { name: /^Reviews \d/ });
      const label = (await metric.getByText("Reviews", { exact: true }).boundingBox())!;
      const value = (await metric.locator(".metric-total").boundingBox())!;
      const trend = (await metric.locator(".activity-sparkline").boundingBox())!;
      assert.ok(
        value.y >= label.y + label.height && value.x === label.x,
        "stack metric label and value",
      );
      assert.ok(
        trend.width >= 72 && trend.height >= 20,
        "reserve chart space independently of toggle icon sizing",
      );
      const rows = page.getByRole("table", { name: "Daily reviews" }).locator("tbody tr");
      assert.equal(await rows.count(), expected.history.length);
      const newest = expected.history.at(-1)!;
      assert.equal(await rows.first().locator("time").getAttribute("datetime"), newest.date);
      assert.deepEqual(
        (await rows.first().locator("td").allTextContents()).slice(1, 5),
        newest.answers.map(String),
      );
      const history = page.getByRole("figure", { name: "Review count by date" });
      assert.equal(await history.locator("path[data-series]").count(), 4);
      await page.mouse.move(0, 0);
      await history.getByRole("application").press("End");
      const values = history.getByRole("tooltip").locator("b");
      await values.nth(newest.answers.length - 1).waitFor();
      assert.deepEqual(await values.allTextContents(), newest.answers.map(String));
      await history.getByRole("application").press("Escape");
      const rowHeight = (await rows.first().boundingBox())!.height;
      assert.ok(rowHeight >= 31 && rowHeight <= 33, "daily review row height: " + rowHeight);
      await page.screenshot({ path: join(directory, "statistics-wide.png") });
      const breakdown = page.getByRole("tablist", { name: "Review breakdown" });
      await breakdown.getByRole("tab", { name: "Daily reviews" }).press("ArrowRight");
      await breakdown.getByRole("tab", { name: "Review responses", selected: true }).waitFor();
      await breakdown.locator('[data-slot="tabs-indicator"]').waitFor();
      await page.getByRole("table", { name: "Review responses" }).getByText("Avg. time").waitFor();
      await page.getByRole("tab", { name: "Daily reviews", exact: true }).click();
      await page.getByRole("button", { name: /^Review time \d/ }).click();
      const day = page.locator("button[data-day]:enabled").first();
      await day.click();
      assert.equal(await day.getAttribute("data-selected-single"), "true");
      await chooseOption(page.getByLabel("Group review history"), "7");
      assert.equal(
        await page
          .getByRole("figure", { name: "Review time in minutes" })
          .locator("path[data-series]")
          .first()
          .evaluate((el) => el.getAttribute("d")!.split("M").length - 1),
        5,
      );
      await chooseOption(page.getByLabel("Forecast period"), "31");
      const backlog = page.getByRole("switch", { name: "Include overdue cards" });
      if ((await backlog.isVisible()) && (await backlog.isChecked())) {
        await backlog.click();
        await backlog.and(page.locator('[aria-checked="false"]')).waitFor();
      }
      assert.equal(
        await page
          .getByRole("figure", { name: "Scheduled cards by due day" })
          .locator("path[data-series]")
          .first()
          .evaluate((el) => el.getAttribute("d")!.split("M").length - 1),
        expected.forecast.filter((count) => count > 0).length,
      );
      await chooseOption(page.getByLabel("Date range"), "365");
      await page.getByRole("button", { name: "Previous month" }).click();
      await page.getByRole("button", { name: "Next month" }).click();
      await chooseOption(page.getByLabel("Date range"), "7");
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 680 });
        await page.locator(".stat-metrics").waitFor();
        assert.ok(
          await metric.locator(".activity-sparkline").isHidden(),
          "keep the total legible at compact widths",
        );
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          "page overflow at " + width,
        );
        if (width === 390)
          await page.screenshot({
            path: join(directory, "statistics-compact.png"),
            fullPage: true,
          });
      }
      await page.getByRole("button", { name: "Browse cards", exact: true }).click();
      await page.getByText("50 matching cards").waitFor();
      await page.getByRole("button", { name: "Expand sidebar" }).click();
      await page.getByRole("button", { name: "Deck library", exact: true }).click();
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "library overflow at 320",
      );
      await page.getByRole("button", { name: "Astronomy", exact: true }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Browse cards", exact: true })
        .click();
      await page.getByText("50 matching cards").waitFor();
      await page.getByRole("button", { name: "Expand sidebar" }).click();
      await page.getByRole("button", { name: "Deck library", exact: true }).click();
      await page.getByRole("button", { name: "Astronomy", exact: true }).click();
      await page.getByRole("button", { name: "View statistics" }).click();
      assert.equal(
        await scope.getAttribute("data-value"),
        String((await engine.call("library", {})).decks.find((d) => d.name === "Astronomy")!.id),
      );
      await page.setViewportSize({ width: 1240, height: 820 });
      await verifyReviewSearch(page, engine.call, directory, week);
      console.log(
        "Verified report scope, time buckets, calendar, forecast, compact layout and card drill-down. Screenshots:",
        directory,
      );
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
} finally {
  engine.close();
  await engine.closed;
}
