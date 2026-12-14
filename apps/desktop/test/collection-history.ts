import assert from "node:assert/strict";
import type { ElectronApplication, Page } from "playwright-core";

export function menuAction(
  runtime: ElectronApplication,
  direction: "undo" | "redo",
  operation = "Add Deck",
) {
  return runtime.evaluate(
    async ({ Menu }, { direction, operation }) => {
      const edit = Menu.getApplicationMenu()!.getMenuItemById("workspace-edit")!.submenu!;
      const item = edit.getMenuItemById("collection-" + direction)!;
      // The collection refresh and the native menu update arrive independently.
      const deadline = Date.now() + 5000;
      while ((!item.enabled || !item.label.includes(operation)) && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 25));
      if (!item.enabled || !item.label.includes(operation))
        throw Error(
          "Unexpected collection menu action: " + JSON.stringify([item.label, item.enabled]),
        );
      item.click();
      return item.label;
    },
    { direction, operation },
  );
}

export async function verifyCollectionHistory(page: Page, runtime: ElectronApplication) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const name = "Menu history";
  await button("New deck").click();
  const input = page.getByLabel("Deck name");
  await input.fill(name);
  const dialog = page.getByRole("dialog", { name: "New deck" });
  await dialog.getByRole("radio", { name: "Helix" }).check();
  await dialog.getByRole("tab", { name: "Symbol" }).click();
  await dialog.getByRole("radio", { name: "Genetics" }).check();
  const cover = '[data-scene="helix"][data-symbol="genetics"]';
  await dialog.locator(".cover-stage " + cover).waitFor();
  await button("Create deck").click();
  await button(name).locator(cover).waitFor();
  assert.match(await menuAction(runtime, "undo"), /Undo/i);
  await button(name).waitFor({ state: "detached" });
  assert.match(await menuAction(runtime, "redo"), /Redo/i);
  await button(name).locator(cover).waitFor();

  await button("New deck").click();
  await input.pressSequentially("Unsaved draft");
  await input.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  assert.equal(await input.inputValue(), "");
  await button("Cancel").click();
  await button(name).waitFor();
  await menuAction(runtime, "undo");
  await button(name).waitFor({ state: "detached" });
}

export async function verifyNoteHistory(page: Page, runtime: ElectronApplication) {
  const panel = page.locator(".inline-detail");
  await page
    .getByRole("button", { name: "What does stellar parallax measure?", exact: true })
    .click();
  const reveal = panel.getByRole("button", { name: "Back", exact: true, pressed: false });
  const preview = panel.frameLocator('iframe[title="Card preview"]');
  async function expectAnswer(answer: string) {
    await reveal.click();
    await preview.getByText(answer, { exact: false }).waitFor();
  }
  await reveal.click();
  await panel.getByRole("button", { name: "Edit note", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit note" });
  const back = editor.getByRole("textbox", { name: "Back", exact: true });
  const before = await back.innerText();
  const after = "An apparent shift in a star’s position relative to distant stars.";
  await back.fill(after);
  await editor.getByRole("button", { name: "Save changes", exact: true }).click();
  await expectAnswer(after);
  await menuAction(runtime, "undo", "Note");
  await expectAnswer(before);
  await menuAction(runtime, "redo", "Note");
  await expectAnswer(after);
  await menuAction(runtime, "undo", "Note");
  await expectAnswer(before);
}
