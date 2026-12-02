import assert from "node:assert/strict";
import type { Locator } from "playwright-core";
import { chooseOption } from "./choose-option.ts";

export async function verifyInsertionOrder(dialog: Locator, reopen: Locator) {
  const order = () => dialog.getByRole("tab", { name: "Order", exact: true }).click();
  const input = dialog.getByRole("combobox", { name: "New card insertion order", exact: true });
  await order();
  assert.match(await input.innerText(), /Sequential/);
  await chooseOption(input, "NEW_CARD_INSERT_ORDER_RANDOM");
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await order();
  assert.match(await input.innerText(), /Random/);
  await chooseOption(input, "NEW_CARD_INSERT_ORDER_DUE");
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await order();
  assert.match(await input.innerText(), /Sequential/);
  await dialog.getByRole("tab", { name: "Learning", exact: true }).click();
}
