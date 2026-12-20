import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyBrowserSearchHistory(page: Page, cardId: number, noteId: number) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const search = page.getByRole("searchbox", { name: /^Search (cards|notes)$/ });
  const menu = page.getByRole("menu", { name: "Recent searches" });
  const card = "cid:" + cardId,
    note = "nid:" + noteId;
  // Focus through a real pointer event. Programmatic focus can land between
  // React's capture and restoration of the previous selection.
  await search.click();
  await page.keyboard.press("ArrowDown");
  await menu.getByText("No recent searches").waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  for (const query of [card, note]) {
    await search.click();
    await search.fill(query);
    await page.keyboard.press("Enter");
  }
  await button("Notes").click();
  await search.fill("unsubmitted");
  await button("Recent searches").click();
  const first = menu.getByRole("menuitem", { name: note, exact: true });
  await first.waitFor();
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), [note, card]);
  await menu.getByRole("menuitem", { name: card, exact: true }).click();
  await page.getByText("1 matching note", { exact: true }).waitFor();
  assert.equal(await search.inputValue(), card);
  await page.reload();
  await button("Card browser").click();
  await search.click();
  await page.keyboard.press("ArrowDown");
  const newest = menu.getByRole("menuitem", { name: card, exact: true });
  await newest.waitFor();
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), [card, note]);
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await menu.waitFor({ state: "hidden" });
  await page.getByText("1 matching card", { exact: true }).waitFor();
  assert.equal(await search.inputValue(), card);
  await button("Clear search").click();
  // The selected history entry clears in a transition. Start the next
  // keyboard interaction only once the empty input has committed.
  await button("Clear search").waitFor({ state: "hidden" });
  await page.getByText("6 matching cards", { exact: true }).waitFor();
  assert.equal(await search.inputValue(), "");
}
