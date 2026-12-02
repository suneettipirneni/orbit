import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function editBrowserAppearance(page: Page, cardId: number, screenshots?: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 1280, height: 800 });
  await button("Note types").click();
  await page
    .locator("button[id^='type-']")
    .filter({ hasText: "Basic (and reversed card)" })
    .first()
    .click();
  const templates = page.getByRole("dialog", { name: "Card template editor", exact: true });
  const appearance = page.getByRole("dialog", { name: "Browser appearance", exact: true });
  await button("Edit template").click();
  await button("Browser appearance").click();
  const font = appearance.getByRole("combobox", { name: "Font family" });
  assert.equal(await font.inputValue(), "Times New Roman");
  await appearance.getByRole("button", { name: "Reset", exact: true }).click();
  await appearance.getByRole("button", { name: "Cancel", exact: true }).click();
  await button("Browser appearance").click();
  assert.equal(await font.inputValue(), "Times New Roman");
  await appearance.getByRole("textbox", { name: "Browser question" }).fill("Catalog · {{Front}}");
  await appearance.getByRole("textbox", { name: "Browser answer" }).fill("Meaning · {{Back}}");
  await font.fill("Georgia");
  await font.press("Tab");
  const size = appearance.getByRole("spinbutton", { name: "Size (px)" });
  await size.fill("3");
  const apply = appearance.getByRole("button", { name: "Apply to draft" });
  assert.ok(await apply.isDisabled());
  await size.fill("16");
  await page.setViewportSize({ width: 390, height: 700 });
  assert.ok(await appearance.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (screenshots)
    await appearance.screenshot({
      path: join(screenshots, "edit-appearance-390.png"),
      animations: "disabled",
    });
  await apply.click();
  await templates.getByRole("button", { name: "Save templates" }).click();
  await templates.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await button("Card browser").click();
  const row = page.locator('[data-browser-row="' + cardId + '"]');
  await row.getByText("Catalog · ABC · سماء", { exact: true }).waitFor();
  await row.getByText("Meaning · Sky", { exact: true }).waitFor();
  assert.equal(
    await row.locator(".browser-row-title").evaluate((el) => getComputedStyle(el).fontSize),
    "16px",
  );
}
