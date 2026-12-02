import { selectWords } from "./select-words.ts";
import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

const passage = "The capital of France is Paris.";

export async function verifyClozeSuggestion(page: Page, directory: string, simulated = false) {
  if (simulated) {
    await page.evaluate((expectedPassage) => {
      let attempts = 0;
      Object.assign(window, {
        orbitCloze: {
          async suggest(_id: string, text: string) {
            if (text !== expectedPassage) throw Error("Unexpected selection");
            attempts += 1;
            if (attempts === 1) return { error: "Model is preparing." };
            return { answer: "Paris" };
          },
          async cancel() {},
        },
      });
    }, passage);
  }
  const supported = await page.evaluate(() => "orbitCloze" in window);
  const requireModel = process.env.ORBIT_TEST_REQUIRE_LOCAL_MODEL === "1";
  if (!supported && requireModel) throw Error("The packaged app did not expose its local model");
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const dialog = page.locator("[data-slot=dialog-content].note-editor");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await chooseOption(dialog.getByLabel("Note type", { exact: true }), { label: "Cloze" });
  const field = dialog.getByRole("textbox", { name: "Text", exact: true });
  await field.focus();
  if (!supported) {
    assert.equal(await button("Suggest cloze").count(), 0);
    assert.ok(await button("Insert cloze").isEnabled());
    await button("Cancel").click();
    return;
  }
  await dialog.getByRole("checkbox", { name: "Keep adding" }).uncheck();
  await field.evaluate(() =>
    document.execCommand(
      "insertHTML",
      false,
      "🌍 {{c1::Europe}}. The capital of France is <i>Paris</i>. Source: atlas.",
    ),
  );
  const original = await field.innerHTML();
  await selectWords(field, passage);
  await button("Suggest cloze").click();
  const panel = dialog.getByRole("region", { name: "Cloze suggestion" });
  const words = panel.getByRole("textbox", { name: "Words to hide" });
  const insert = panel.getByRole("button", { name: "Insert into text" });
  if (simulated) {
    await panel.getByText("Model is preparing.").waitFor();
    await panel.getByRole("button", { name: "Retry" }).click();
  }
  await words.waitFor({ timeout: 65000 });
  assert.equal(await panel.locator(".passage-text").innerText(), passage);
  const answer = await words.inputValue();
  if (simulated || requireModel) {
    assert.ok(
      answer && passage.includes(answer),
      "Expected an on-device answer: " + (await panel.innerText()),
    );
    assert.equal(await panel.locator("mark").innerText(), answer);
  }
  await panel.getByRole("button", { name: "Dismiss" }).click();
  assert.equal(await field.innerHTML(), original);
  await selectWords(field, passage);
  await button("Suggest cloze").click();
  await words.waitFor({ timeout: 65000 });
  await words.fill("Rome");
  assert.ok(await insert.isDisabled());
  await words.fill("Paris");
  assert.equal(await panel.locator("mark").innerText(), "Paris");
  if (await dialog.locator(".draft-preview").isVisible())
    await page
      .frameLocator('iframe[title="Draft card content"]')
      .getByText(/capital of France/)
      .waitFor();
  await page.screenshot({ path: join(directory, "cloze-suggestion.png"), scale: "css" });
  if (simulated) {
    await page.setViewportSize({ width: 390, height: 640 });
    // Capture the stock dialog after its resize transition reaches the compact viewport.
    await page.waitForFunction(() => {
      const dialog = document.querySelector('[data-slot="dialog-content"].note-editor');
      const box = dialog?.getBoundingClientRect();
      return (
        box && box.x >= 0 && box.y >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
      );
    });
    await page.screenshot({
      path: join(directory, "cloze-suggestion-compact.png"),
      scale: "css",
      animations: "disabled",
    });
    const box = await insert.boundingBox();
    assert.ok(
      box && box.y >= 0 && box.x >= 0 && box.y + box.height <= 640 && box.x + box.width <= 390,
    );
    await page.setViewportSize({ width: 1240, height: 800 });
  }
  await insert.click();
  await panel.waitFor({ state: "hidden" });
  assert.ok((await field.textContent())?.includes("{{c2::Paris}}"));
  await field.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  assert.equal(await field.innerHTML(), original, "One editor Undo restores the formatted passage");
  await field.press(process.platform === "darwin" ? "Meta+Shift+z" : "Control+Shift+z");
  assert.ok((await field.textContent())?.includes("{{c2::Paris}}"));
  const formatted = await field.locator("i,em").allTextContents();
  assert.ok(
    formatted.some((text) => text.includes("Paris")),
    JSON.stringify({ original, inserted: await field.innerHTML() }),
  );
  await button("Add note").click();
  await dialog.waitFor({ state: "detached" });
}
