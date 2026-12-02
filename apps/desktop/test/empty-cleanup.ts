import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyEmptyCleanup(page: Page, directory: string) {
  await page.getByRole("button", { name: "Collection tools", exact: true }).click();
  await page.getByRole("button", { name: /^Empty cards/ }).click();
  await page.getByRole("button", { name: "Find empty cards" }).click();
  const manage = page.getByRole("button", { name: "Manage all empty cards…" });
  const dialog = page.getByRole("dialog", { name: "Clean up empty cards" });
  const keep = dialog.getByRole("checkbox", { name: "Keep notes with only empty cards" });
  await page.getByRole("button", { name: "Surviving answer" }).waitFor();
  await page.screenshot({
    path: join(directory, "empty-card-results.png"),
    scale: "css",
    animations: "disabled",
  });
  const search = page.getByRole("searchbox", { name: "Search Notes with empty cards" });
  await search.fill("Orientation");
  await page.getByText("1 of 2 notes", { exact: true }).waitFor();
  await manage.click();
  assert.ok(await keep.isChecked());
  await page.screenshot({
    path: join(directory, "empty-card-cleanup-default.png"),
    scale: "css",
    animations: "disabled",
  });
  await keep.uncheck();
  await dialog.getByText("Deleting 2 cards will also delete 1 note.").waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await manage.evaluate((el) => document.activeElement === el));
  await manage.click();
  assert.ok(await keep.isChecked());
  await dialog.getByRole("button", { name: "Delete 1 card", exact: true }).click();
  await page.getByText("Deleted 1 empty card. All notes were kept.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Undo cleanup" }).click();
  await page.getByText("Cleanup undone.").waitFor();
  await manage.click();
  await keep.uncheck();
  await page.screenshot({
    path: join(directory, "empty-card-cleanup.png"),
    scale: "css",
    animations: "disabled",
  });
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 320, height: 568 });
  const submit = dialog.getByRole("button", { name: "Delete 2 cards and 1 note" });
  const rect = await submit.boundingBox();
  assert.ok(
    rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 320 && rect.y + rect.height <= 568,
  );
  await page.screenshot({
    path: join(directory, "empty-card-cleanup-compact.png"),
    scale: "css",
    animations: "disabled",
  });
  await submit.click();
  await page.getByText("No empty cards found.", { exact: true }).waitFor();
  const picker = page.getByRole("combobox", { name: "Check results" });
  const box = await picker.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 320);
  await picker.click();
  await page.getByRole("option").nth(1).waitFor();
  await page.keyboard.press("Escape");
  const undo = page.getByRole("button", { name: "Undo cleanup" });
  await undo.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: join(directory, "empty-card-cleanup-receipt-compact.png"),
    scale: "css",
    animations: "disabled",
  });
  await undo.click();
  await page.getByText("Cleanup undone.").waitFor();
  await page.setViewportSize(viewport);
}
