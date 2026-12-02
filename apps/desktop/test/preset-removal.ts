import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

export async function verifyPresetRemoval(page: Page, dialog: Locator, reopen: Locator) {
  const remove = dialog.getByRole("button", { name: "Remove preset", exact: true });
  assert.equal(await remove.isDisabled(), true, "Default preset cannot be removed");
  await dialog.getByRole("button", { name: "Copy preset", exact: true }).click();
  await dialog.getByRole("textbox", { name: "New preset name" }).fill("Temporary preset");
  await dialog.getByRole("button", { name: "Create and apply", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await remove.click();
  const confirmation = page.getByRole("alertdialog");
  await confirmation.getByRole("heading", { name: "Remove Temporary preset?" }).waitFor();
  await confirmation.getByText(/Move all 1 deck using this preset/).waitFor();
  assert.match(
    await confirmation.getByRole("combobox", { name: "Replacement preset" }).innerText(),
    /Default/,
  );
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  const select = dialog.getByRole("combobox", { name: "Study preset", exact: true });
  assert.match(await select.innerText(), /Temporary preset/);
  await remove.click();
  await confirmation.getByRole("button", { name: "Remove and reassign", exact: true }).click();
  await confirmation.waitFor({ state: "hidden" });
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  assert.match(await select.innerText(), /Default/);
  assert.equal(await remove.isDisabled(), true);
  await select.click();
  assert.equal(
    await page.getByRole("option", { name: "Temporary preset", exact: true }).count(),
    0,
  );
  await page.getByRole("option", { name: "Default", exact: true }).click();
  await page.getByRole("listbox").waitFor({ state: "hidden" });
}
