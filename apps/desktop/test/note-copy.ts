import assert from "node:assert/strict";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { menuAction } from "./collection-history.ts";

export async function verifyNoteCopy(page: Page, runtime: ElectronApplication, directory: string) {
  const original = "What does stellar parallax measure?";
  const variation = "What apparent motion does stellar parallax describe?";
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const editor = page.getByRole("dialog", { name: "Create copy", exact: true });
  const front = editor.getByRole("textbox", { name: "Front", exact: true });
  await button(original).click();
  await button("Create copy of note").waitFor();
  await runtime.evaluate(({ Menu }) => {
    const command = Menu.getApplicationMenu()?.getMenuItemById("create-note-copy");
    if (!command?.enabled) throw Error("Create Copy of Note is unavailable for the inspected card");
    command.click();
  });
  await front.waitFor();
  assert.equal(await front.innerText(), original);
  assert.equal(
    await editor.getByRole("textbox", { name: "Back", exact: true }).innerText(),
    "Apparent displacement as Earth orbits the Sun.",
  );
  assert.ok(await editor.getByRole("button", { name: "Add copy" }).isEnabled());
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await editor.waitFor({ state: "detached" });
  await page.getByText("28 matching cards", { exact: true }).waitFor();

  await button("Notes").click();
  await button(original).click();
  await button("Create copy of note").click();
  await front.fill(variation);
  assert.equal(
    await editor.getByRole("combobox", { name: "Deck", exact: true }).innerText(),
    "Astronomy",
  );
  assert.equal(
    await editor.getByRole("combobox", { name: "Note type", exact: true }).innerText(),
    "Basic",
  );
  await editor.getByRole("button", { name: "Remove tag stars", exact: true }).waitFor();
  await editor
    .frameLocator('iframe[title="Draft card content"]')
    .getByText(variation, { exact: true })
    .waitFor();
  await page.screenshot({ path: join(directory, "create-note-copy.png"), scale: "css" });
  await editor.getByRole("button", { name: "Add copy" }).click();
  await editor.waitFor({ state: "detached" });
  await button("Cards").click();
  await page.getByText("29 matching cards", { exact: true }).waitFor();
  await button(variation).click();
  const panel = page.locator(".inline-detail");
  await panel.getByText("No recorded reviews.").waitFor();
  assert.equal(await panel.locator(".grid-state").innerText(), "New");
  await menuAction(runtime, "undo", "Note");
  await page.getByText("28 matching cards", { exact: true }).waitFor();
  await button(original).click();
  await panel.getByRole("heading", { name: "Review history" }).waitFor();
  assert.equal(await panel.locator('section[aria-label="Review history"] li').count(), 3);
}
