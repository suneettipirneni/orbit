import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright-core";

export async function verifyNoteTags(page: Page, runtime: ElectronApplication, directory: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Notes").click();
  const rows = page.getByRole("table", { name: "Notes" }).locator("tbody tr");
  await rows.first().getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  await button("Tags").waitFor();
  await runtime.evaluate(({ Menu }) => {
    const tags = Menu.getApplicationMenu()?.getMenuItemById("open-batch-tags");
    if (!tags?.enabled) throw Error("Edit Selected Tags should be available for checked notes.");
    tags.click();
  });
  await page.getByText("2 selected notes · 2 cards").waitFor();
  await page.getByLabel("Tags to add").fill("study::weekend");
  await page.screenshot({ path: join(directory, "note-tags.png") });
  await button("Add tags").click();
  await page.getByText("Updated tags on 2 notes.").waitFor();
  await button("Undo").click();
  await page.getByText("Tag change undone.").waitFor();
  await rows.first().getByRole("button").first().click();
  await button("Edit note").click();
  const editor = page.getByRole("dialog", { name: "Edit note" });
  const front = await editor.getByRole("textbox", { name: "Front", exact: true }).innerText();
  await editor
    .frameLocator('iframe[title="Draft card content"]')
    .getByText(front.trim(), { exact: true })
    .waitFor();
  await page.screenshot({ path: join(directory, "edit-note.png") });
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await button("Cards").click();
}
