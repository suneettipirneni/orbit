import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifySourceDialog(page: Page, directory: string) {
  const add = page.getByRole("button", { name: "Add note", exact: true });
  await add.click();
  const editor = page.getByRole("dialog", { name: "Add note" });
  await editor.getByRole("button", { name: "Fields & templates" }).click();
  const trigger = editor.getByRole("button", { name: "Edit templates…" });
  await trigger.click();
  const layout = page.getByRole("dialog", { name: "Card template editor" });
  const source = layout.getByRole("textbox", { name: "Front template source" });
  await source.waitFor();
  assert.equal(await page.locator("dialog").count(), 0);
  assert.equal(await source.evaluate((el) => getComputedStyle(el).fontSize), "12px");
  const firstToken = source.locator(".anki-source-token").first();
  const original = await firstToken.getAttribute("title");
  assert.ok(original?.startsWith("{{"));
  await source.focus();
  await source.press("ControlOrMeta+Home");
  await chooseOption(layout.getByRole("combobox", { name: "Insert field" }), { label: "Back" });
  assert.equal(
    await source.locator("p").first().locator(".anki-source-token").first().getAttribute("title"),
    "{{Back}}",
  );
  await source.focus();
  await source.press("ControlOrMeta+a");
  await source.evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData(
      "text/plain",
      '<article class="flashcard">\n  <header>{{Deck}}</header>\n  <p>{{Front}}</p>\n</article>',
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }),
    );
  });
  await source.press("ControlOrMeta+End");
  await source.press("Enter");
  await source.pressSequentially("{{F");
  const matches = layout.getByRole("listbox", { name: "Code completions" });
  await matches.getByRole("option", { name: "Front", exact: true }).waitFor();
  await source.press("ArrowDown");
  assert.equal(
    await matches.getByRole("option", { name: "FrontSide" }).getAttribute("aria-selected"),
    "true",
  );
  await source.press("ArrowUp");
  assert.equal(
    await matches.getByRole("option", { name: "Front", exact: true }).getAttribute("aria-selected"),
    "true",
  );
  await page.screenshot({ path: join(directory, "template-completions.png"), scale: "css" });
  await matches.getByRole("option", { name: "Front", exact: true }).click();
  await source.locator('[title="{{Front}}"]').last().waitFor();
  await layout.getByRole("tab", { name: "Styling" }).click();
  const css = layout.getByRole("textbox", { name: "Styling source" });
  await css.focus();
  await css.press("ControlOrMeta+End");
  await css.press("Enter");
  await css.pressSequentially(".hint { font-si");
  await matches.getByRole("option", { name: "font-size", exact: true }).click();
  assert.match(await css.innerText(), /font-size:/);
  await layout.getByRole("button", { name: "Cancel", exact: true }).click();
  await layout.getByRole("button", { name: "Discard changes", exact: true }).click();
  await layout.waitFor({ state: "detached" });
  assert.equal(await trigger.evaluate((el) => document.activeElement === el), true);
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "detached" });
  assert.equal(await add.evaluate((el) => document.activeElement === el), true);
}
