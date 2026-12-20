import { expandSidebar } from "./expand-sidebar.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifySidebarDrag(page: Page) {
  const tree = page.getByRole("tree", { name: "Browser sources" });
  const item = (name: string) => tree.getByRole("treeitem", { name, exact: true });
  const undo = page.getByRole("button", { name: "Undo branch move", exact: true });
  async function moveTagToRoot() {
    // Keep both ends in view. Scrolling the target into view after
    // pointer-down can move the source out from under the pointer.
    await item("plot_1").evaluate((el) =>
      el.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await item("plot_1").dragTo(item("Tags"), {
      sourcePosition: { x: 24, y: 12 },
      steps: 8,
    });
  }
  await expandSidebar(page);
  const select = page.getByRole("button", { name: "Select branches to move", exact: true });
  await select.click();
  await item("Natural history").click();
  await item("Geology").click();
  assert.equal(await item("Natural history").getAttribute("aria-selected"), "true");
  assert.equal(await item("Geology").getAttribute("aria-selected"), "true");
  await item("Geology").dragTo(item("Branch move destination"));
  await page.getByText("Moved 2 deck branches.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("Natural history").waitFor();
  assert.equal(await item("Natural history").getAttribute("aria-level"), "3");
  await item("Field guide").waitFor();
  assert.equal(await item("Field guide").getAttribute("aria-level"), "4");
  await undo.click();
  await page.getByText("Branch move undone.", { exact: true }).waitFor();
  await select.click();
  await expandSidebar(page);
  await select.click();
  await expandSidebar(page);
  await item("plot_1").click();
  await item("plotA1").click();
  assert.equal(await item("plot_1").getAttribute("aria-selected"), "true");
  assert.equal(await item("plotA1").getAttribute("aria-selected"), "true");
  await moveTagToRoot();
  await page.getByText("Moved tag branch to the top level.", { exact: true }).waitFor();
  await expandSidebar(page);
  assert.equal(await item("plot_1").getAttribute("aria-level"), "2");
  assert.equal(await item("plotA1").getAttribute("aria-level"), "2");
  await undo.click();
  await page.getByText("Branch move undone.", { exact: true }).waitFor();
  await select.click();
  await expandSidebar(page);
  await item("Geology").dragTo(item("Natural history"));
  await page.getByText("Moved deck to Natural history::Geology.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("Geology").waitFor();
  assert.equal(await item("Geology").getAttribute("aria-level"), "3");
  await undo.click();
  await page.getByText("Branch move undone.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("Geology").waitFor();
  assert.equal(await item("Geology").getAttribute("aria-level"), "2");
  await expandSidebar(page);
  await item("plot_1").dragTo(item("plotA1"));
  await page.getByText("Moved tag branch to survey::plotA1.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("plot_1").waitFor();
  assert.equal(await item("plot_1").getAttribute("aria-level"), "4");
  await undo.click();
  await page.getByText("Branch move undone.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("plot_1").waitFor();
  assert.equal(await item("plot_1").getAttribute("aria-level"), "3");
  await moveTagToRoot();
  await page.getByText("Moved tag branch to the top level.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("plot_1").waitFor();
  assert.equal(await item("plot_1").getAttribute("aria-level"), "2");
  await undo.click();
  await page.getByText("Branch move undone.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("Field guide").dragTo(item("Decks"));
  await page.getByText("Moved deck to Field guide.", { exact: true }).waitFor();
  await expandSidebar(page);
  await item("Field guide").waitFor();
  assert.equal(await item("Field guide").getAttribute("aria-level"), "2");
  await undo.click();
  await page.getByText("Branch move undone.", { exact: true }).waitFor();
  await expandSidebar(page);
}
