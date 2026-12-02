import { chooseBrowserView } from "./choose-browser-view.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright-core";

export async function verifyNoteMarks(page: Page, runtime: ElectronApplication, directory: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const first = "What does stellar parallax measure?";
  const second = "Which star is nearest the Sun?";
  await button(first).click();
  await button("Mark note").click();
  await button("Unmark note").waitFor();
  await page.getByText("Marked 1 note.", { exact: true }).waitFor();
  await page.getByRole("checkbox", { name: "Select " + first, exact: true }).check();
  await page.getByRole("checkbox", { name: "Select " + second, exact: true }).check();
  await button("Unmark selected notes").click({ trial: true });
  await runtime.evaluate(({ Menu }) => {
    const action = Menu.getApplicationMenu()?.getMenuItemById("toggle-note-mark");
    if (!action?.enabled) throw Error("Missing mark command for checked notes");
    action.click();
  });
  await button("Mark selected notes").waitFor();
  assert.equal(
    await page.getByRole("checkbox", { name: "Select " + first, exact: true }).isChecked(),
    true,
  );
  assert.equal(
    await page.getByRole("checkbox", { name: "Select " + second, exact: true }).isChecked(),
    true,
  );
  await button("Mark selected notes").click();
  await button("Unmark selected notes").waitFor();
  await button("Clear selection").click();
  await chooseBrowserView(page, "marked", "cards");
  await page.getByText("2 matching cards", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("grid").locator('tbody button[aria-description="Marked note"]').count(),
    2,
  );
  await button(first).click();
  await button("Unmark note").waitFor();
  assert.deepEqual(await page.locator(".grid-tags").allInnerTexts(), ["stars", "stars"]);
  assert.ok(
    await page
      .locator(".inline-detail .drawer-title-group p")
      .evaluate(
        (el) =>
          el.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight) + 1,
      ),
  );
  await page.screenshot({ path: join(directory, "marked-notes.png"), scale: "css" });
  await runtime.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(320, 360),
  );
  const drawer = page.getByRole("dialog", { name: first, exact: true });
  await page.waitForFunction(() => innerWidth === 320);
  if (!(await drawer.isVisible())) await button(first).click();
  await drawer.getByRole("button", { name: "Unmark note", exact: true }).waitFor();
  await page.waitForFunction(() => {
    const panel = document.querySelector(".detail-drawer");
    return panel && panel.getBoundingClientRect().right <= innerWidth + 1;
  });
  await page.screenshot({ path: join(directory, "marked-note-drawer.png"), scale: "css" });
  await drawer.getByRole("button", { name: "Unmark note", exact: true }).click();
  await drawer.waitFor({ state: "detached" });
  await page.getByText("1 matching card", { exact: true }).waitFor();
  await button("Undo").click();
  await runtime.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1280, 800),
  );
  await page.getByText("2 matching cards", { exact: true }).waitFor();
  await page.getByRole("button", { name: /^Filters/ }).click();
  const filter = page.getByRole("dialog", { name: "Filters" });
  await filter.getByRole("button", { name: "Apply filters" }).click();
  await page.getByText("2 matching cards", { exact: true }).waitFor();
  assert.match(await page.getByRole("searchbox").inputValue(), /tag:re:\^marked\$/);
  await button("Clear search").click();
  await button("Notes").click();
  await chooseBrowserView(page, "marked", "notes");
  await page.getByText("2 matching notes", { exact: true }).waitFor();
  const rows = page.getByRole("table", { name: "Notes" }).locator("tbody tr");
  await rows.first().getByRole("button").click();
  await button("Unmark note").click();
  await page.getByText("1 matching note", { exact: true }).waitFor();
  await button("Undo").click();
  await page.getByText("2 matching notes", { exact: true }).waitFor();
  await page.getByRole("checkbox", { name: "Select loaded notes" }).check();
  await button("Unmark selected notes").click();
  await page.getByText("No notes match this search.").waitFor();
  await chooseBrowserView(page, "all", "notes");
  await button("Cards").click();
  await page.getByText("28 matching cards", { exact: true }).waitFor();
}
