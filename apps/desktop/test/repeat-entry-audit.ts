import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyRepeatEntry(page: Page, engine: { call: Call }) {
  await page.setViewportSize({ width: 1240, height: 800 });
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const dialog = page.locator("[data-slot=dialog-content].note-editor");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const field = (name: string) => dialog.getByRole("textbox", { name, exact: true });
  const model = dialog.getByLabel("Note type", { exact: true });
  await chooseOption(model, { label: "Cloze" });
  await field("Text").fill("Unsubmitted {{c1::draft}}");
  await chooseOption(model, { label: "Basic" });
  await chooseOption(dialog.getByLabel("Deck", { exact: true }), { label: "Astronomy" });
  await dialog.getByRole("checkbox", { name: "Keep adding", exact: true }).check();
  await button("Keep Back for next note").click();
  await dialog.locator(".field-pin[aria-pressed=true]").waitFor();
  await field("Front").fill("First entry in this session");
  await field("Back").fill("Observing guide, chapter 2");
  await field("Tags").fill("repeat-entry");
  let drop = true;
  await page.route("**/api", async (route) => {
    if (!drop || route.request().postDataJSON()?.command !== "createNextNote")
      return route.continue();
    drop = false;
    const committed = await route.fetch();
    assert.equal(committed.status(), 200);
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Lost the save response." }),
    });
  });
  await button("Add note").click();
  await dialog.getByRole("alert").getByText("Lost the save response.").waitFor();
  assert.equal(await field("Front").innerText(), "First entry in this session");
  await button("Add note").click();
  await dialog.getByRole("status").getByText("1 note added").waitFor();
  await page.unroute("**/api");
  const matches = () =>
    engine.call("browseNotes", { query: "tag:repeat-entry deck:Astronomy", scope: "all", page: 0 });
  assert.equal((await matches()).total, 1);
  assert.equal(await field("Front").innerText(), "");
  assert.equal(await field("Back").innerText(), "Observing guide, chapter 2");
  assert.ok(await button("Remove tag repeat-entry").isVisible());
  await chooseOption(model, { label: "Cloze" });
  assert.equal(await field("Text").innerText(), "Unsubmitted {{c1::draft}}");
  await field("Text").fill("");
  await chooseOption(model, { label: "Basic" });
  await button("Keep Front for next note").click();
  await dialog.locator(".field-pin[aria-pressed=true]").nth(1).waitFor();
  await button("Keep Back for next note").click();
  await dialog
    .locator('[aria-label="Keep Back for next note"][aria-pressed=false]:enabled')
    .waitFor();
  await field("Front").fill("Second entry in this session");
  // Saving is gated on the draft, not the contenteditable DOM text.
  await button("Add note").and(page.locator(":enabled")).waitFor();
  await field("Front").and(page.locator(":focus")).waitFor();
  await page.keyboard.press("Control+Enter");
  await dialog
    .getByRole("status")
    .getByText("2 notes added")
    .waitFor()
    .catch(async (error) => {
      throw new Error("Repeat entry after keyboard save: " + (await dialog.innerText()), {
        cause: error,
      });
    });
  await page.waitForFunction(() => document.activeElement?.id === "note-field-1");
  assert.equal(await field("Front").innerText(), "Second entry in this session");
  assert.equal(await field("Back").innerText(), "");
  assert.equal((await matches()).total, 2);
  await button("Close").click();
  await dialog.waitFor({ state: "detached" });
}
