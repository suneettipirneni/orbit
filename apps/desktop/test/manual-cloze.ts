import { readEditableNote } from "@orbit/collection/editable-note";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";
import { chooseOption } from "./choose-option.ts";
import { selectWords } from "./select-words.ts";

export async function createManualCloze(page: Page) {
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add note" });
  await chooseOption(dialog.getByLabel("Note type", { exact: true }), { label: "Cloze" });
  await dialog.getByRole("checkbox", { name: "Keep adding" }).uncheck();
  const field = dialog.getByRole("textbox", { name: "Text", exact: true });
  const insert = dialog.getByRole("button", { name: "Insert cloze", exact: true });
  await field.focus();
  await field.evaluate(() =>
    document.execCommand(
      "insertHTML",
      false,
      'Cartography: <b>magnetic</b> <a href="https://example.org/pole">north</a>, true north::direction. ',
    ),
  );
  const original = await field.innerHTML();
  await selectWords(field, "magnetic north");
  await insert.click();
  assert.match((await field.textContent()) ?? "", /\{\{c1::magnetic north\}\}/);
  assert.equal(await field.locator("b").innerText(), "magnetic");
  assert.equal(await field.locator('a[href="https://example.org/pole"]').innerText(), "north");
  await field.press("ControlOrMeta+z");
  assert.equal(await field.innerHTML(), original);
  await selectWords(field, "magnetic north");
  await field.press("ControlOrMeta+Shift+c");
  await selectWords(field, "true north::direction");
  await dialog.getByRole("button", { name: "Same card", exact: true }).click();
  assert.match((await field.textContent()) ?? "", /\{\{c1::true north::direction\}\}/);
  await field.press("ControlOrMeta+z");
  await selectWords(field, "true north::direction");
  await insert.click({ modifiers: ["Alt"] });
  assert.match((await field.textContent()) ?? "", /\{\{c1::true north::direction\}\}/);
  await field.evaluate((element) =>
    window.getSelection()!.collapse(element, element.childNodes.length),
  );
  await field.press("ControlOrMeta+Shift+c");
  await page.keyboard.insertText("longitude");
  assert.match((await field.textContent()) ?? "", /\{\{c2::longitude\}\}$/);
  await selectWords(field, "Cartography");
  await field.press("ControlOrMeta+Alt+Shift+c");
  assert.match((await field.textContent()) ?? "", /^\{\{c2::Cartography\}\}/);

  await dialog.getByRole("button", { name: "Add note", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
}

export async function verifyManualCloze(page: Page, engine: { call: Call }, path: string) {
  await createManualCloze(page);
  const cards = await engine.call("cardGridSource", {
    query: "note:Cloze longitude magnetic",
    scope: "all",
    page: 0,
  });
  assert.equal(cards.total, 2);
  const saved = await readEditableNote(path, { cardId: cards.rows[0].id });
  assert.match(saved.fields[0].html, /<b>magnetic<\/b>/);
  assert.match(saved.fields[0].html, /href="https:\/\/example.org\/pole"/);
  assert.match(saved.fields[0].html, /\{\{c1::true north::direction\}\}/);
}
