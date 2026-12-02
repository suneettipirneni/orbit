import assert from "node:assert/strict";
import type { Page } from "playwright-core";

type MenuCommand = (key: string, enabled: boolean, click?: boolean) => Promise<void>;

async function focusedSearch(page: Page, text: string) {
  await page.waitForFunction((text) => {
    const field = document.activeElement;
    return (
      field instanceof HTMLInputElement &&
      field.id === "card-search" &&
      field.value === text &&
      field.selectionStart === 0 &&
      field.selectionEnd === text.length
    );
  }, text);
}

export async function verifyCardFocus(page: Page, menu: MenuCommand) {
  const search = page.getByRole("searchbox", { name: "Search cards" });
  const target = page.locator("tr[data-inspected] button[aria-pressed=true]");
  const rowId = await target.getAttribute("id");
  const draft = await search.inputValue();
  await menu("search", true, true);
  await focusedSearch(page, draft);
  await search.press("ControlOrMeta+Shift+L");
  await page.waitForFunction((id) => document.activeElement?.id === id, rowId);
  await menu("results", true, true);
  assert.equal(await target.evaluate((el) => document.activeElement === el), true);
  await target.press("ControlOrMeta+f");
  await focusedSearch(page, draft);
  await menu("note", true, true);
  const editor = page.getByRole("dialog", { name: "Edit note" });
  await editor.waitFor();
  await page.waitForFunction(
    () => document.activeElement?.matches(".note-rich,.note-source") === true,
  );
  assert.equal(
    await editor.locator(".note-rich,.note-source").first().innerText(),
    await target.textContent(),
  );
  for (const action of ["search", "results", "note"]) await menu(action, false);
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "hidden" });
  assert.equal(await search.inputValue(), draft);
}

export async function verifyCompactFocus(page: Page, menu: MenuCommand) {
  const drawer = page.locator(".detail-drawer");
  const search = page.getByRole("searchbox", { name: "Search notes" });
  const title = (await drawer.locator(".detail-title").innerText()).trim();
  const draft = await page.locator("#card-search").inputValue();
  await menu("search", true, true);
  await drawer.waitFor({ state: "hidden" });
  await focusedSearch(page, draft);
  const row = page.getByRole("button", { name: title, exact: true }).first();
  await row.click();
  await drawer.waitFor();
  await menu("results", true, true);
  await drawer.waitFor({ state: "hidden" });
  await page.waitForFunction(
    (title) => document.activeElement?.textContent?.trim() === title,
    title,
  );
  await page.keyboard.press("ControlOrMeta+Shift+E");
  const editor = page.getByRole("dialog", { name: "Edit note" });
  await editor.waitFor();
  await page.waitForFunction(
    () => document.activeElement?.matches(".note-rich,.note-source") === true,
  );
  assert.equal(await editor.locator(".note-rich,.note-source").first().innerText(), title);
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "hidden" });
  await search.fill("this-result-does-not-exist");
  await search.press("Enter");
  await page.getByText("No notes match this search.", { exact: true }).waitFor();
  await menu("results", false);
  await menu("note", false);
  await menu("search", true, true);
  await focusedSearch(page, "this-result-does-not-exist");
}

export async function verifySourceFocus(page: Page, menu: MenuCommand) {
  const search = page.getByRole("searchbox", { name: "Search cards" });
  await search.fill("Atlas 001");
  await search.press("Enter");
  await page
    .locator("tr[data-browser-row]")
    .getByRole("button", { name: "Atlas 001", exact: true })
    .click();
  await menu("note", true, true);
  await page.waitForFunction(
    () => document.activeElement?.matches("#note-field-0.note-source") === true,
    undefined,
    { timeout: 5000 },
  );
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Edit note" }).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await page.getByText(/Result .* of 123$/).waitFor();
}
