import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyBrowserAutocomplete(page: Page) {
  const input = page.getByRole("searchbox", { name: "Search cards" });
  const list = page.getByRole("listbox", { name: /suggestions$/ });
  await input.click();
  await page.keyboard.press("Control+Space");
  await list.waitFor();
  await input.press("Escape");
  await list.waitFor({ state: "hidden" });
  await input.fill("no");
  await input.press("Tab");
  assert.equal(await input.inputValue(), "note:");
  await list.getByRole("option", { name: "Basic (and reversed card)", exact: true }).click();
  const base = 'note:"Basic (and reversed card)" ';
  assert.equal(await input.inputValue(), base);
  await page.keyboard.type("is:ne");
  await input.press("ArrowDown");
  const selected = list.getByRole("option", { selected: true });
  assert.equal(
    await selected.getAttribute("id"),
    await input.getAttribute("aria-activedescendant"),
  );
  await input.press("Enter");
  assert.equal(await input.inputValue(), base + "is:new ");
  await list.waitFor({ state: "hidden" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Change AND to OR").click();
  assert.equal(await input.inputValue(), base + "OR is:new ");
  await button("Exclude State New").click();
  assert.equal(await input.inputValue(), base + "OR -is:new ");
  await button("Remove Card state Not New").click();
  assert.equal(await input.inputValue(), base.trim());
  await input.press("Backspace");
  assert.equal(await input.inputValue(), "");
  await input.fill("is:new");
  await input.press("Escape");
  assert.equal(await input.inputValue(), "is:new");
  await input.press("Escape");
  assert.equal(await input.inputValue(), "");

  // Exercise multiline paste without changing the user's system clipboard.
  const pasted = '("deck:Natural history" OR deck:Geology)\n-is:suspended';
  await input.evaluate((field, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    field.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
  }, pasted);
  assert.equal(await input.inputValue(), pasted.replace("\n", " "));
  await button("Change OR to AND").waitFor();
  await button("Change AND to OR").waitFor();
  await button("Edit Deck Natural history").waitFor();
  await button("Include State Suspended").waitFor();
  await input.press("Escape");
  assert.equal(await input.inputValue(), "");
}
