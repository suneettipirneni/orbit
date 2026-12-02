import { scrollBrowser } from "./scroll-browser.ts";
import { readBrowserCards } from "@orbit/collection/card-grid-page";
import { readCreationOptions } from "@orbit/collection/creation-options";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyTagPanel(page: Page, engine: { call: Call }, directory: string) {
  const { databasePath } = await engine.call("collectionReadContext", {});
  const options = await readCreationOptions(databasePath);
  const model = options.models.find((m) => m.name === "Basic (and reversed card)")!;
  await engine.call("createNote", {
    guid: "tagScopeAudit",
    deckId: options.deckId,
    modelId: model.id,
    names: model.fields.map((f) => f.name),
    fields: ["Leaf", "Feuille"],
    tags: "botany plant plant::leaf",
  });
  const search = page.getByRole("searchbox");
  await search.fill("tag:botany");
  await search.press("Enter");
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByText("2 matching cards").waitFor();
  const first = page.locator(".browser-table tbody [role=checkbox]").first();
  await first.check();
  const trigger = page.getByRole("button", { name: "Tags", exact: true });
  await trigger.click();
  const drawer = page.getByRole("dialog", { name: "Edit tags" });
  await drawer.getByText("1 selected card · 1 note").waitFor();
  await drawer.getByText("One additional card shares these note tags.").waitFor();
  await page.setViewportSize({ width: 1240, height: 800 });
  await page.locator(".inline-detail").getByText("1 selected card · 1 note").waitFor();
  const sibling = page.locator(".browser-table tbody [role=checkbox]").nth(1);
  await sibling.check();
  await page.locator(".inline-detail").getByText("2 selected cards · 1 note").waitFor();
  assert.equal(await page.getByText("One additional card shares these note tags.").count(), 0);
  await sibling.uncheck();
  await page.setViewportSize({ width: 390, height: 640 });
  await drawer.getByText("1 selected card · 1 note").waitFor();
  await drawer.getByLabel("Tags to add").fill("fieldwork::spring");
  await drawer.getByRole("button", { name: "Add tags", exact: true }).click();
  await page.getByText("Updated tags on 1 note.").waitFor();
  const matches = (query: string) =>
    readBrowserCards(databasePath, () =>
      engine.call("cardGridSource", { query, scope: "all", page: 0 }),
    );
  assert.equal((await matches("tag:fieldwork::spring")).total, 2);
  await first.check();
  await trigger.click();
  await drawer.getByRole("button", { name: "Remove", exact: true }).click();
  await drawer.getByLabel("Tags to remove").fill("plant");
  assert.equal(await drawer.getByRole("button", { name: /^plant::leaf / }).isDisabled(), true);
  await page.screenshot({ path: join(directory, "tag-compact.png") });
  await drawer.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.id === "open-batch-tags", undefined, {
    timeout: 3000,
  });
  assert.equal((await matches("tag:plant::leaf")).total, 2);
  await trigger.click();
  await drawer.getByRole("button", { name: "Remove", exact: true }).click();
  await drawer.getByRole("button", { name: /^plant / }).click();
  await drawer.getByRole("button", { name: "Remove tags", exact: true }).click();
  await page.getByText("Updated tags on 1 note.").waitFor();
  assert.equal((await matches("tag:plant::leaf")).total, 0);
  assert.equal((await matches("tag:botany tag:fieldwork::spring")).total, 2);
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await page.getByRole("table", { name: "Notes" }).waitFor();
  await search.fill("tag:botany OR tag:batch-audit");
  await search.press("Enter");
  await page.getByText("53 matching notes").waitFor();
  const notes = page.getByRole("table", { name: "Notes" });
  const sortField = notes.locator('thead [data-column="noteFld"]');
  if ((await sortField.getAttribute("aria-sort")) !== "ascending") {
    await notes.getByRole("button", { name: "Sort by sort field" }).click();
  }
  await notes.locator('[data-column="noteFld"][aria-sort="ascending"]').waitFor();
  const rows = notes.locator("tbody tr[data-browser-row]");
  await rows.filter({ hasText: "Leaf" }).getByRole("checkbox").check();
  await scrollBrowser(page, "end", 53);
  const otherId = Number((await rows.first().locator("th button").getAttribute("id"))!.slice(5));
  await notes.locator(`[data-browser-row="${otherId}"]`).getByRole("checkbox").check();
  await trigger.click();
  await page.getByText("2 selected notes · 3 cards").waitFor();
  await page.getByLabel("Tags to add").fill("expedition::spring");
  await page.getByRole("button", { name: "Add tags", exact: true }).click();
  await page.getByText("Updated tags on 2 notes.").waitFor();
  const tagged = await matches("tag:expedition::spring");
  const leaf = (await matches("tag:botany")).rows[0].noteId;
  assert.deepEqual(new Set(tagged.rows.map((row) => row.noteId)), new Set([leaf, otherId]));
  assert.equal(tagged.total, 3);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByText("Tag change undone.").waitFor();
  assert.equal((await matches("tag:expedition::spring")).total, 0);
}
