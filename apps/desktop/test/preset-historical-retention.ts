import assert from "node:assert/strict";
import type { Locator } from "playwright-core";

export async function verifyHistoricalRetention(dialog: Locator, reopen: Locator) {
  const fsrs = () => dialog.getByRole("tab", { name: "FSRS", exact: true }).click();
  const enabled = dialog.getByRole("switch", { name: "Use FSRS", exact: true });
  const training = () =>
    dialog.getByRole("button", { name: "Training history", exact: true }).click();
  const input = dialog.getByRole("textbox", { name: "Historical retention", exact: true });
  const save = dialog.getByRole("button", { name: "Save changes", exact: true });
  await fsrs();
  await enabled.check();
  await training();
  assert.equal(await input.inputValue(), "90");
  await input.fill("49.9");
  assert.equal(await save.isDisabled(), true);
  await dialog.getByText("Enter a percentage from 70 to 97.", { exact: true }).waitFor();
  await input.fill("87.5");
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await fsrs();
  await training();
  assert.equal(await input.inputValue(), "87.5");
  await input.fill("90");
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await fsrs();
  await training();
  assert.equal(await input.inputValue(), "90");
  await enabled.uncheck();
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
}
