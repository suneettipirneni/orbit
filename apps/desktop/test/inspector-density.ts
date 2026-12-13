import assert from "node:assert/strict";
import type { ElectronApplication, Locator, Page } from "playwright-core";
import { menuAction } from "./collection-history.ts";

export async function verifyCompactInspector(panel: Locator) {
  const density = await panel.evaluate((el) => {
    const reviews = el.querySelectorAll("section:has(> header h3) li");
    const last = reviews[reviews.length - 1].getBoundingClientRect();
    const footer = el.querySelector(".drawer-footer")!.getBoundingClientRect();
    const properties = Array.from(
      el.querySelectorAll('section[aria-label="Card details"] dl > div'),
    );
    const body = el.querySelector(".drawer-body")!;
    const bodyBounds = body.getBoundingClientRect();
    const originalScroll = body.scrollTop;
    body.scrollTop = body.scrollHeight;
    const lastReachable =
      reviews[reviews.length - 1].getBoundingClientRect().bottom <= footer.top + 1;
    body.scrollTop = originalScroll;
    return {
      rows: reviews.length,
      propertyRows: new Set(properties.map((row) => Math.round(row.getBoundingClientRect().top)))
        .size,
      content: Math.round(last.bottom - el.getBoundingClientRect().top),
      row: reviews[0].getBoundingClientRect().height,
      footer: footer.height,
      fits: last.bottom <= footer.top + 1,
      lastReachable,
      shortViewport: innerHeight < 600,
      footerFits: footer.bottom <= innerHeight + 1 && footer.top >= bodyBounds.bottom - 1,
      navigationFits: Array.from(
        el.querySelectorAll('[aria-label="Result navigation"] button'),
      ).every((button) => {
        const bounds = button.getBoundingClientRect();
        return bounds.width >= 28 && bounds.height >= 28 && bounds.right <= innerWidth + 1;
      }),
      labelsFit: Array.from(el.querySelectorAll('section[aria-label="Card details"] dt')).every(
        (label) =>
          label.getBoundingClientRect().height <=
          parseFloat(getComputedStyle(label).lineHeight) + 1,
      ),
    };
  });
  assert.equal(density.rows, 3);
  assert.equal(density.propertyRows, 4);
  // The larger shared type scale keeps content within 560px at compact widths.
  // Four legible property rows, paired summary metrics and 32px review rows
  // replace the former two-column/22px compressed treatment. The short window
  // must scroll its body while keeping both footer actions accessible.
  assert.ok(
    density.labelsFit &&
      (density.shortViewport || density.fits) &&
      density.lastReachable &&
      density.footerFits &&
      density.navigationFits &&
      density.content <= 560 &&
      density.row >= 32 &&
      density.row <= 34,
    JSON.stringify(density),
  );
  console.log("Compact card inspector", density);
}

export async function verifyLongerHistory(page: Page) {
  const search = page.getByRole("searchbox", { name: "Search cards" });
  await search.fill("prop:reps>=4");
  await search.press("Enter");
  const grid = page.getByRole("grid");
  await grid.locator("tbody tr th button").first().click();
  const panel = page.locator(".inline-detail");
  await panel.getByRole("heading", { name: "Review history" }).waitFor();
  const reviews = parseInt(
    await panel.locator("section:has(> header h3) header [data-slot=badge]").innerText(),
    10,
  );
  assert.ok(reviews >= 4);
  assert.equal(await panel.locator("section:has(> header h3) li").count(), Math.min(8, reviews));
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.getByText("28 matching cards").waitFor();
}

export async function verifyLongQuestion(page: Page, runtime: ElectronApplication) {
  const panel = page.locator(".detail-drawer");
  const preview = panel.frameLocator('iframe[title="Card preview"]');
  const original = await preview.locator("#qa").innerText();
  const edit = panel.getByRole("button", { name: "Edit note" });
  await edit.click();
  const editor = page.getByRole("dialog", { name: "Edit note" });
  const question =
    "An observer measures a star from opposite sides of Earth's orbit. ".repeat(14) +
    "How does the angular displacement change with distance?";
  await editor.getByRole("textbox", { name: "Front", exact: true }).fill(question);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await preview.getByText(question, { exact: true }).waitFor();
  await (await runtime.browserWindow(page)).evaluate((win) => win.setContentSize(320, 420));
  await page.waitForFunction(() => innerHeight === 420);
  await panel.getByRole("button", { name: "Fields", exact: true }).click();
  await panel.locator(".note-fields").waitFor();
  assert.deepEqual(await panel.locator(".note-fields dt").allTextContents(), ["Front", "Back"]);
  await panel
    .getByText("Apparent displacement as Earth orbits the Sun.", { exact: true })
    .scrollIntoViewIfNeeded();
  const body = panel.locator(".drawer-body");
  await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const bounds = await panel.evaluate((el) => {
    const boundsOf = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
    const body = boundsOf(".drawer-body");
    const footer = boundsOf(".drawer-footer");
    return {
      titleScrolled: boundsOf(".note-fields dd").top < body.top,
      historyVisible: boundsOf("section:has(> header h3)").bottom <= footer.top,
      footerFits: footer.bottom <= innerHeight && footer.top >= body.bottom - 1,
    };
  });
  assert.ok(Object.values(bounds).every(Boolean), JSON.stringify(bounds));
  await edit.click({ trial: true });
  await panel.getByRole("button", { name: "Preview" }).click({ trial: true });
  await menuAction(runtime, "undo", "Note");
  await preview.getByText(original, { exact: true }).waitFor();
}
