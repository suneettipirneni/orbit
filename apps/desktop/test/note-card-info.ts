import assert from "node:assert/strict";
import type { ElectronApplication, Page } from "playwright-core";

export async function verifyNoteCardInfo(
  runtime: ElectronApplication,
  page: Page,
  first: number,
  second: number,
) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const row = button("First specimen");
  const search = page.getByRole("searchbox", { name: "Search notes" });
  const previousQuery = await search.inputValue();
  const query = "cid:" + second;
  await search.fill(query);
  await search.press("Enter");
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Card info", exact: true }).click();

  async function expectCard(index: number, id: number) {
    await page.getByText(`Card ${index} of 2`, { exact: true }).waitFor();
    await button("Note details").click();
    const fields = page.locator(".card-note-details dl > div");
    const field = fields.filter({ has: page.getByText("Card ID", { exact: true }) });
    await field.getByText(String(id), { exact: true }).waitFor();
  }
  await expectCard(1, first);
  assert.ok(await button("Previous card").isDisabled());
  await button("Next card").click();
  await expectCard(2, second);
  assert.ok(await button("Next card").isDisabled());

  const opened = runtime.waitForEvent("window");
  await button("Preview").click();
  const preview = await opened;
  try {
    await preview
      .frameLocator('iframe[title="Card content"]')
      .getByText("Back", { exact: true })
      .waitFor();
  } finally {
    await preview.close();
  }
  await page.getByRole("link", { name: "Back to card browser" }).click();
  assert.equal(await search.inputValue(), query);
  assert.equal(
    await page.locator(".browser-table tbody [role=checkbox]").first().getAttribute("aria-checked"),
    "true",
  );
  await button("Clear selection").click();
  await search.fill(previousQuery);
  await search.press("Enter");
  await row.click();
  await button("Card info").waitFor();
  await runtime.evaluate(({ Menu }) => {
    const action = Menu.getApplicationMenu()?.getMenuItemById("browser-card-info");
    if (!action?.enabled) throw Error("Browser Card Info must be available for the inspected note");
    action.click();
  });
  await expectCard(1, first);
  await page.getByRole("link", { name: "Back to card browser" }).click();
}
