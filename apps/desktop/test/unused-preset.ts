import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";
import { chooseOption } from "./choose-option.ts";

export async function verifyUnusedPreset(page: Page, dialog: Locator, reopen: Locator) {
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const select = dialog.getByRole("combobox", { name: "Study preset", exact: true });
  const steps = dialog.getByRole("textbox", { name: "Learning steps", exact: true });
  const original = await steps.inputValue();
  async function save(label: string) {
    await button(label).click();
    await dialog.waitFor({ state: "hidden" });
    await reopen.click();
    await select.waitFor();
  }
  async function editUnused(name: string) {
    await chooseOption(select, { label: name });
    await dialog.getByRole("button", { name: "Edit preset only", exact: true }).click();
    await dialog.getByText("Unused preset · no deck assignments will change.").waitFor();
  }
  await button("Copy preset").click();
  await dialog.getByRole("textbox", { name: "New preset name" }).fill("Unused test");
  await save("Create and apply");
  await chooseOption(select, { label: "Default" });
  await save("Use preset");
  await editUnused("Unused test");
  assert.equal(await button("Save changes").isDisabled(), true);
  await steps.fill("4m 12m");
  await button("Rename preset").click();
  await dialog.getByRole("textbox", { name: "Preset name", exact: true }).fill("Prepared test");
  await save("Save changes");
  assert.match(await select.innerText(), /Default/);
  assert.equal(await steps.inputValue(), original);
  await editUnused("Prepared test");
  assert.equal(await steps.inputValue(), "4m 12m");
  await dialog.getByRole("tab", { name: "FSRS", exact: true }).click();
  assert.equal(await dialog.getByRole("switch", { name: "Use FSRS" }).count(), 0);
  await dialog.getByRole("tab", { name: "Learning", exact: true }).click();
  await button("Restore preset defaults").click();
  const confirmation = page.getByRole("alertdialog");
  await confirmation.getByRole("button", { name: "Restore defaults", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  assert.match(await select.innerText(), /Default/);
  await editUnused("Prepared test");
  assert.equal(await steps.inputValue(), original);
  await button("Remove preset").click();
  await confirmation.getByText(/This preset is unused/).waitFor();
  assert.equal(await confirmation.getByRole("combobox").count(), 0);
  await confirmation.getByRole("button", { name: "Cancel", exact: true }).click();
  await button("Remove preset").click();
  await confirmation.getByRole("button", { name: "Remove preset", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  assert.match(await select.innerText(), /Default/);
  await select.click();
  assert.equal(await page.getByRole("option", { name: "Prepared test", exact: true }).count(), 0);
  await page.getByRole("option", { name: "Default", exact: true }).click();
  await page.getByRole("listbox").waitFor({ state: "hidden" });
  console.log(
    "Unused preset edit, rename, defaults, cancel and removal preserved the deck assignment.",
  );
}
