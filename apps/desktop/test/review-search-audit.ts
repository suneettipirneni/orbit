import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Call, StudyStatistics } from "@orbit/contracts";
import type { Page } from "playwright-core";

export async function verifyReviewSearch(
  page: Page,
  call: Call,
  directory: string,
  report: StudyStatistics,
) {
  const scope = page.getByLabel("Deck scope");
  await chooseOption(scope, { label: "Astronomy" });
  await chooseOption(page.getByLabel("Date range"), "7");
  const search = page.getByRole("searchbox", { name: "Search cards" });
  async function checkCards(query: string) {
    const reference = await call("cardGridSource", { page: 0, scope: "all", query });
    assert.ok(reference.total > 0 && reference.total <= 50);
    await page
      .getByText(reference.total + " matching card" + (reference.total === 1 ? "" : "s"), {
        exact: true,
      })
      .waitFor();
    const table = page.getByRole("grid", { name: "Cards" });
    const viewport = table.locator("..");
    await viewport.evaluate((el) => {
      el.scrollTop = 0;
    });
    const found = new Set<number>();
    for (let step = 0; step < 30 && found.size < reference.total; step++) {
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      for (const id of await table
        .locator("[data-browser-row]")
        .evaluateAll((els) => els.map((el) => Number(el.getAttribute("data-browser-row")))))
        found.add(id);
      await viewport.evaluate((el) => {
        el.scrollTop += Math.max(100, el.clientHeight / 2);
      });
    }
    assert.deepEqual(found, new Set(reference.rows.map((row) => row.id)));
  }
  const day = report.history[2];
  await page.getByRole("button", { name: "Browse cards reviewed on " + day.date }).click();
  await checkCards("deck:Astronomy prop:rated=-4");
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await chooseOption(scope, { label: "Astronomy" });
  await chooseOption(page.getByLabel("Date range"), "7");
  const selectedDay = report.history[1];
  const dateName = new Date(selectedDay.date + "T12:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  if (selectedDay.date.slice(0, 7) !== report.history.at(-1)!.date.slice(0, 7))
    await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("button", { name: new RegExp("^" + dateName + ", ") }).click();
  await page.getByRole("button", { name: "Browse selected day, " + selectedDay.date }).click();
  await checkCards("deck:Astronomy prop:rated=-5");
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await chooseOption(scope, { label: "Astronomy" });
  await chooseOption(page.getByLabel("Date range"), "7");
  await page.getByRole("tab", { name: "Review responses", exact: true }).click();
  await page.getByRole("button", { name: "Browse cards rated Again in this period" }).click();
  await checkCards("deck:Astronomy rated:7:1");
  await search.fill("");
  await search.press("Enter");
  const filters = page.getByRole("button", { name: /^Filters/ });
  await filters.click();
  const dialog = page.getByRole("dialog", { name: "Filters" });
  await chooseOption(dialog.getByLabel("Column", { exact: true }), "rated");
  await chooseOption(dialog.getByLabel("Answer rating"), "2");
  await chooseOption(dialog.getByLabel("Operator", { exact: true }), "on");
  await dialog.getByLabel("Study days ago").fill("2");
  await page.screenshot({ path: join(directory, "review-history-filter.png"), scale: "css" });
  await page.setViewportSize({ width: 320, height: 680 });
  const valueBox = await dialog.locator(".rating-filter-value").boundingBox();
  const removeBox = await dialog.getByLabel("Remove condition").boundingBox();
  assert.ok(
    valueBox &&
      removeBox &&
      valueBox.y >= removeBox.y + removeBox.height &&
      valueBox.x + valueBox.width <= 320,
  );
  await page.screenshot({
    path: join(directory, "review-history-filter-compact.png"),
    scale: "css",
  });
  await dialog.getByRole("button", { name: "Apply filters" }).click();
  assert.equal(await search.inputValue(), "prop:rated=-2:2");
  await checkCards("prop:rated=-2:2");
  await filters.click();
  await chooseOption(dialog.getByLabel("Operator", { exact: true }), "not");
  await dialog.getByLabel("Number of study days").fill("0");
  assert.equal(
    await dialog
      .locator("form")
      .evaluate((form) => form instanceof HTMLFormElement && form.checkValidity()),
    false,
  );
  await dialog.getByLabel("Number of study days").fill("7");
  await dialog.getByRole("button", { name: "Apply filters" }).click();
  assert.equal(await search.inputValue(), "-rated:7:2");
  for (const field of ["edited", "introduced"]) {
    await filters.click();
    await chooseOption(dialog.getByLabel("Column", { exact: true }), field);
    await dialog.getByLabel("Value", { exact: true }).fill("7");
    await dialog.getByRole("button", { name: "Apply filters" }).click();
    assert.equal(await search.inputValue(), field + ":7");
    const expected = await call("cardGridSource", { scope: "all", query: field + ":7", page: 0 });
    if (expected.total)
      await page
        .getByText(expected.total + " matching card" + (expected.total === 1 ? "" : "s"), {
          exact: true,
        })
        .waitFor();
    else await page.getByText("No cards match this search.", { exact: true }).waitFor();
  }
}
