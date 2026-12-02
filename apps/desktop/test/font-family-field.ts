import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyFontFamilyField(page: Page) {
  const manage = page.getByRole("button", { name: "Manage fields…" });
  const dialog = page.getByRole("dialog", { name: "Manage fields for note type" });
  const font = dialog
    .locator('[data-slot="input-group"]')
    .getByRole("combobox", { name: "Font family" });
  await manage.click();
  const original = await font.inputValue();
  await font.fill("Helv");
  await page.getByRole("option", { name: "Helvetica", exact: true }).click();
  assert.equal(await font.inputValue(), "Helvetica");
  await font.fill("Local study font");
  await font.press("Tab");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await manage.click();
  assert.equal(await font.inputValue(), "Local study font");
  await font.fill(original);
  await font.press("Tab");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
}
