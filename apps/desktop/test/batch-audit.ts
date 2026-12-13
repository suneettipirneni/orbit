import { scrollBrowser } from "./scroll-browser.ts";
import { readCreationOptions } from "@orbit/collection/creation-options";
import { verifyAllMatches } from "./all-matches-audit.ts";
import { verifyNotesAcrossPages } from "./type-conversion-pages.ts";
import { verifyNoteDeletion } from "./delete-notes-audit.ts";
import { verifyScheduling } from "./schedule-audit.ts";
import { verifyGrid } from "./grid-audit.ts";
import { verifySavedSearches } from "./saved-search-audit.ts";
import { verifyCardActions } from "./card-action-audit.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyBatch(page: Page, engine: { call: Call }, directory: string) {
  const opts = await readCreationOptions(
    (await engine.call("collectionReadContext", {})).databasePath,
  );
  const model = opts.models.find((m) => m.name === "Basic")!;
  await engine.call("createDeck", { name: "Fieldwork::Archive" });
  for (let index = 0; index < 52; index++) {
    await engine.call("createNote", {
      guid: "audit-batch-" + index,
      deckId: opts.deckId,
      modelId: model.id,
      names: model.fields.map((field) => field.name),
      fields: ["Specimen " + index, "Field record"],
      tags: index === 0 ? "batch-audit fieldwork::samples::stone" : "batch-audit",
    });
  }
  await page.reload();
  await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Card browser", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search cards" });
  await search.click();
  await page.keyboard.type("tag:batch-audit", { delay: 100 });
  assert.equal(await search.inputValue(), "tag:batch-audit");
  await page.keyboard.press("Enter");
  await page.getByText("52 matching cards").waitFor();
  await verifyAllMatches(page, engine, directory);
  await verifySavedSearches(page, directory);
  await verifyGrid(page, directory);
  const last = page.locator(".browser-table tbody button").last();
  const question = await last.innerText();
  await last.click();
  await page.getByRole("button", { name: "Card info", exact: true }).click();
  await page.locator("[data-card-question]").getByText(question, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Next card", exact: true }).click();
  await page.waitForFunction((q) => {
    const next = document.querySelector("[data-card-question] h2")?.textContent;
    return !!next && next !== q;
  }, question);
  await page.getByRole("button", { name: "Previous card", exact: true }).click();
  await page.locator("[data-card-question]").getByText(question, { exact: true }).waitFor();
  await page.getByRole("link", { name: "Back to card browser" }).click();
  await page.getByRole("button", { name: "Close details" }).click();
  await scrollBrowser(page, "start");
  const checks = page.locator(".browser-table tbody [role=checkbox]");
  const all = page.getByRole("checkbox", { name: "Select loaded cards" });
  await scrollBrowser(page, "end");
  await scrollBrowser(page, "start");
  await all.check();
  await page.getByText("52 selected", { exact: true }).waitFor();
  await checks.first().uncheck();
  assert.ok(await all.evaluate((el) => el.getAttribute("aria-checked") === "mixed"));
  await scrollBrowser(page, "end", 52);
  assert.equal(await all.isChecked(), false);
  await checks.last().uncheck();
  await page.getByText("50 selected").waitFor();
  await scrollBrowser(page, "start");
  assert.equal(await checks.first().isChecked(), false);
  assert.equal(await checks.nth(1).isChecked(), true);
  await page.getByRole("button", { name: "Move deck" }).click();
  const move = page.getByRole("button", { name: "Move 50 cards" });
  assert.equal(await move.isEnabled(), false);
  const filter = page.getByRole("searchbox", { name: "Find destination deck" });
  const branch = page.getByRole("button", { name: "Collapse Fieldwork" });
  await branch.click();
  assert.equal(await page.getByRole("radio", { name: "Fieldwork::Archive" }).count(), 0);
  await page.getByRole("button", { name: "Expand Fieldwork" }).click();
  await page.getByRole("radio", { name: "Fieldwork", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  assert.ok(await page.getByRole("radio", { name: "Fieldwork::Archive" }).isChecked());
  await filter.fill("archive");
  await page.getByRole("radio", { name: "Fieldwork::Archive" }).check();
  await filter.fill("absent deck");
  await page.getByText("No matching decks.").waitFor();
  assert.equal(await move.isEnabled(), false);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.id === "open-card-move", undefined, {
    timeout: 3000,
  });
  await page.getByText("50 selected").waitFor();
  await page.getByRole("button", { name: "Move deck" }).click();
  await page.getByRole("radio", { name: "Fieldwork::Archive" }).check();
  await move.click();
  await page.getByText("Moved 50 cards to Fieldwork::Archive.").waitFor();
  const moved = await engine.call("cardGridSource", {
    query: "deck:Fieldwork::Archive tag:batch-audit",
    scope: "all",
    page: 0,
  });
  assert.equal(moved.total, 50);
  await verifyCardActions(page, engine, directory);
  await verifyScheduling(page, engine);
  await checks.first().check();
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await page.getByText("52 matching notes").waitFor();
  await page.getByText("1 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Clear selection", exact: true }).click();
  await verifyNotesAcrossPages(page, engine);
  await verifyNoteDeletion(page, engine);
}
