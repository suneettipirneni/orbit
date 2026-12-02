import assert from "node:assert/strict";
import type { Locator } from "playwright-core";

export async function verifyManualParameters(dialog: Locator, reopen: Locator) {
  const fsrs = () => dialog.getByRole("tab", { name: "FSRS", exact: true }).click();
  const enabled = dialog.getByRole("switch", { name: "Use FSRS", exact: true });
  const expand = () =>
    dialog.getByRole("button", { name: "Model parameters", exact: true }).click();
  const input = dialog.getByRole("textbox", { name: "FSRS parameters", exact: true });
  const save = dialog.getByRole("button", { name: "Save changes", exact: true });
  await fsrs();
  await enabled.check();
  await expand();
  assert.equal(await input.getAttribute("readonly"), "");
  await dialog.getByRole("button", { name: "Edit parameters", exact: true }).click();
  await input.fill("1, 2, 3");
  assert.equal(await save.isDisabled(), true);
  await dialog
    .getByText("Enter 17, 19 or 21 comma-separated numbers, or clear to use defaults.", {
      exact: true,
    })
    .waitFor();
  const values =
    "0.3, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542";
  await input.fill(values);
  assert.equal(
    await dialog.getByRole("button", { name: "Optimize", exact: true }).isDisabled(),
    true,
  );
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await fsrs();
  await expand();
  assert.equal(await input.inputValue(), values);
  await dialog.getByRole("button", { name: "Edit parameters", exact: true }).click();
  await dialog.getByRole("button", { name: "Use default parameters", exact: true }).click();
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await fsrs();
  await expand();
  assert.equal(await input.inputValue(), "");
  await enabled.uncheck();
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
}
