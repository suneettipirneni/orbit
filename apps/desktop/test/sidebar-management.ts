import { expandSidebar } from "./expand-sidebar.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifySidebarManagement(page: Page) {
  const tree = page.getByRole("tree", { name: "Browser sources" });
  const item = (name: string) => tree.getByRole("treeitem", { name, exact: true });
  await expandSidebar(page);
  await item("plot_1").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Manage tag…", exact: true }).waitFor();
  await page.screenshot({
    path: "/tmp/orbit-source-menu.png",
    scale: "css",
    animations: "disabled",
  });
  await page.getByRole("menuitem", { name: "Manage tag…", exact: true }).click();
  const tags = page.getByRole("dialog", { name: "Manage tags", exact: true });
  const name = tags.getByRole("textbox", { name: "Full tag name" });
  assert.equal(await name.inputValue(), "survey::plot_1");
  await name.fill("survey::renamed");
  await tags.getByRole("button", { name: "Rename", exact: true }).click();
  await tags.getByText(/Renamed “survey::plot_1”/).waitFor();
  await tags.getByRole("button", { name: "Undo", exact: true }).click();
  await tags.getByText("Tag change undone.", { exact: true }).waitFor();
  await tags.getByRole("button", { name: "Close", exact: true }).click();
  await tags.waitFor({ state: "hidden" });
  await expandSidebar(page);
  await item("Geology").focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Organize deck…", exact: true }).click();
  const deck = page.getByRole("dialog", { name: "Organize deck", exact: true });
  await deck.getByRole("textbox", { name: "Deck name" }).waitFor();
  await page.screenshot({
    path: "/tmp/orbit-source-deck.png",
    scale: "css",
    animations: "disabled",
  });
  await deck.getByRole("textbox", { name: "Deck name" }).fill("Earth sciences");
  await deck.getByRole("button", { name: "Save changes", exact: true }).click();
  await deck.waitFor({ state: "hidden" });
  await page.getByText("Saved Earth sciences.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("Earth sciences").waitFor();
  await page.getByRole("alert").getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByText("Deck change undone.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("Geology").waitFor();
  await expandSidebar(page);
}
