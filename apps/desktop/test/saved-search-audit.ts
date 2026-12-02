import { chooseOption } from "./choose-option.ts";
import { join } from "node:path";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
export async function verifySavedSearches(page: Page, directory: string) {
  const open = page.getByRole("button", { name: "Saved searches", exact: true });
  await open.focus();
  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: "Search cards" });
  assert.equal(await search.evaluate((el) => document.activeElement === el), true);
  await search.fill("tag:batch-audit OR tag:astronomy");
  await open.click();
  await page.getByRole("button", { name: "Save current search" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Fieldwork queue");
  await chooseOption(page.getByRole("combobox", { name: "Browser view", exact: true }), "new");
  assert.equal(
    await page
      .getByRole("combobox", { name: "Browser view", exact: true })
      .getAttribute("data-value"),
    "new",
  );
  await page.getByRole("button", { name: "Save search", exact: true }).click();
  await page.getByRole("button", { name: "Run Fieldwork queue" }).waitFor();
  await page.screenshot({ path: join(directory, "saved-searches-compact.png") });
  await page.getByRole("button", { name: "Edit Fieldwork queue" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Fieldwork today");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Run Fieldwork today" }).click();
  assert.match(await search.inputValue(), /^\(.*OR.*\) is:new$/);
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await open.click();
  await page.getByRole("button", { name: "Run Fieldwork today" }).click();
  await page.getByRole("searchbox", { name: "Search notes" }).waitFor();
  assert.equal(await page.getByRole("grid").count(), 0);
  await page.reload();
  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Card browser", exact: true }).click();
  await open.click();
  await page.getByRole("button", { name: "Edit Fieldwork today" }).click();
  await page.getByRole("button", { name: "Remove saved search" }).click();
  await page.getByRole("button", { name: "Keep search" }).click();
  await page.getByRole("button", { name: "Remove saved search" }).click();
  await page.getByRole("button", { name: "Remove search", exact: true }).click();
  await page.getByText("No saved searches in this collection.").waitFor();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await search.fill("tag:batch-audit");
  await search.press("Enter");
  await page.getByText("52 matching cards").waitFor();
}
