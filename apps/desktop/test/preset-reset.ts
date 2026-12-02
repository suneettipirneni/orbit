import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

export async function verifyPresetReset(page: Page, dialog: Locator, reopen: Locator) {
  const steps = dialog.getByRole("textbox", { name: "Learning steps", exact: true });
  const original = await steps.inputValue();
  const restore = dialog.getByRole("button", { name: "Restore preset defaults", exact: true });
  await steps.fill("3m 12m");
  assert.equal(await restore.isDisabled(), true);
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await restore.click();
  const confirmation = page.getByRole("alertdialog");
  await confirmation.getByRole("heading", { name: /Restore .* defaults/ }).waitFor();
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await steps.inputValue(), "3m 12m");
  await restore.click();
  await confirmation.getByRole("button", { name: "Restore defaults", exact: true }).click();
  await confirmation.waitFor({ state: "hidden" });
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  assert.equal(await steps.inputValue(), original);
  assert.equal(
    await dialog.getByRole("button", { name: "Save changes", exact: true }).isDisabled(),
    true,
  );
}
