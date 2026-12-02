import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { menuAction } from "./collection-history.ts";

export async function verifyNoteTypeConversion(
  page: Page,
  runtime: ElectronApplication,
  directory: string,
) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const choice = (name: string) => page.getByRole("combobox", { name, exact: true });
  const row = page
    .getByRole("grid")
    .getByRole("row")
    .filter({ has: button("What does stellar parallax measure?") });
  await row.getByRole("checkbox").check();
  await runtime.evaluate(({ Menu }) => {
    const action = Menu.getApplicationMenu()?.getMenuItemById("open-change-note-type");
    if (!action?.enabled) throw new Error("Missing note type command for checked card");
    action.click();
  });
  const target = choice("New type");
  await target.click();
  await page.getByRole("option", { name: "Basic", exact: true }).click();
  await choice("Front — Copy from").waitFor();
  assert.ok(await button("Change type").isDisabled());
  await target.click();
  await page.getByRole("option", { name: "Basic (and reversed card)", exact: true }).click();
  await choice("Card 2 — Keep schedule from").waitFor();
  await chooseOption(choice("Front — Copy from"), "-1");
  await page.locator(".drawer-footer").getByText("Removes 1 field.").waitFor();
  await chooseOption(choice("Front — Copy from"), { label: "Front" });
  await chooseOption(choice("Front — Copy from"), { label: "Back" });
  assert.equal(await choice("Back — Copy from").getAttribute("data-value"), "0");
  await chooseOption(choice("Card 2 — Keep schedule from"), { label: "Card 1" });
  assert.equal(await choice("Card 1 — Keep schedule from").getAttribute("data-value"), "-1");
  await page.screenshot({ path: join(directory, "change-note-type-wide.png"), scale: "css" });
  await runtime.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(320, 480),
  );
  const drawer = page.getByRole("dialog", { name: "Change note type", exact: true });
  await drawer.waitFor();
  assert.equal(await choice("Front — Copy from").getAttribute("data-value"), "1");
  assert.equal(await choice("Card 2 — Keep schedule from").getAttribute("data-value"), "0");
  assert.ok(
    await drawer.locator(".drawer-body").evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.screenshot({ path: join(directory, "change-note-type-drawer.png"), scale: "css" });
  await button("Change type").click();
  await page.getByText("Changed 1 note to Basic (and reversed card).", { exact: true }).waitFor();
  await page.getByText("29 matching cards", { exact: true }).waitFor();
  await menuAction(runtime, "undo", "Note Type");
  await page.getByText("28 matching cards", { exact: true }).waitFor();
  await runtime.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1280, 800),
  );
  await button("What does stellar parallax measure?").waitFor();
}
