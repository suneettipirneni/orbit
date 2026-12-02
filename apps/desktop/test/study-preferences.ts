import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyStudyPreferences(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Preferences", exact: true })
    .getByRole("button", { name: "Collection", exact: true })
    .click();
  const configure = page
    .getByRole("group", { name: "Study preferences", exact: true })
    .getByRole("button", { name: "Configure" });
  await configure.click();
  const dialog = page.getByRole("dialog", { name: "Study preferences" });
  const seconds = dialog.getByLabel("Learn ahead limit (seconds)");
  const previous = Number(await seconds.inputValue());
  const updated = previous === 300 ? 600 : 300;
  await seconds.fill(String(updated));
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "hidden" });
  await configure.click();
  assert.equal(await seconds.inputValue(), String(updated));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Deck library", exact: true }).click();
}
