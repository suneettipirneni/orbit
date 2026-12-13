import { chooseBrowserView } from "./choose-browser-view.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyStudySearch(page: Page, defaultQuery: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Create filtered deck" });
  const term = (second = false) =>
    dialog.getByRole("searchbox", {
      name: second ? "Second search expression" : "Search expression",
      exact: true,
    });
  await page.getByRole("heading", { name: "28 cards", exact: true }).waitFor();
  await button("Browse cards in Astronomy").click();
  await page.getByText("15 matching cards", { exact: true }).waitFor();
  await button("Remove Deck Astronomy").waitFor();
  const initial = page.getByRole("searchbox", { name: "Search cards" });
  assert.match(await initial.inputValue(), /^did:\d+$/);
  assert.ok(await initial.evaluate((el) => parseFloat(getComputedStyle(el).textIndent) < 0));
  await button("Deck library").click();
  const find = page.getByRole("searchbox", { name: "Find deck" });
  await find.click();
  await find.fill("Geography");
  await page.getByText("1 deck", { exact: true }).waitFor();
  await find.press("ArrowDown");
  await page.locator(".queue [data-row-focus]:focus").waitFor();
  await page.keyboard.press("Control+Enter");
  await page.getByText("6 matching cards", { exact: true }).waitFor();
  await button("Deck library").click();
  await button("Clear deck search").click();
  await button("Browse all cards").click();
  await page.getByText("28 matching cards", { exact: true }).waitFor();
  const cards = page.getByRole("grid", { name: "Cards" });
  await cards.locator("tbody tr").first().waitFor();
  await button("Search options").click();
  await page.getByRole("menuitem", { name: "Create filtered deck…" }).click();
  assert.equal(await term().inputValue(), "");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await button("Notes").click();
  await chooseBrowserView(page, "new", "notes");
  await page.getByText("6 matching notes", { exact: true }).waitFor();
  const selection = page
    .getByRole("table", { name: "Notes" })
    .locator("tbody [role=checkbox]")
    .first();
  await selection.check();
  const draft = "tag:stars OR tag:harmony";
  const search = page.getByRole("searchbox", { name: "Search notes" });
  await search.fill(draft);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("orbit:filteredDeck")));
  assert.equal(await term().inputValue(), "(" + draft + ") is:new");
  await dialog.getByRole("button", { name: "Preview cards" }).click();
  await dialog.getByText("4 eligible cards", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await search.inputValue(), draft);
  assert.equal(await selection.isChecked(), true);
  await search.press("Control+Alt+g");
  assert.equal(await term(true).inputValue(), "(" + draft + ") is:new");
  assert.equal(await term().inputValue(), defaultQuery);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await chooseBrowserView(page, "marked", "notes");
  await button("Search options").click();
  await page.getByRole("menuitem", { name: "Use search as second filter…" }).click();
  assert.equal(await term(true).inputValue(), "(" + draft + ") tag:re:^marked$");
  await page.setViewportSize({ width: 390, height: 760 });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1360, height: 820 });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await chooseBrowserView(page, "new", "notes");
  await search.press("Control+g");
  await dialog.getByLabel("Deck name", { exact: true }).fill("New music and astronomy");
  await dialog.getByRole("button", { name: "Create filtered deck", exact: true }).click();
  await button("Edit filter").waitFor();
  await button("Empty deck").click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("button:disabled")].some((b) => b.textContent === "Empty deck"),
  );
}
