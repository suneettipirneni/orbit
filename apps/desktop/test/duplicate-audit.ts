import { readEditorDuplicates } from "@orbit/collection/editor-duplicates";
import { readCreationOptions } from "@orbit/collection/creation-options";
import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyDuplicateEditor(page: Page, engine: { call: Call }) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  const dialog = page.locator("[data-slot=dialog-content].note-editor");
  const question = "What causes the phases of the Moon?";
  const setType = dialog.getByLabel("Note type", { exact: true });
  await chooseOption(setType, { label: "Basic" });
  const front = dialog.getByRole("textbox", { name: "Front", exact: true });
  const back = dialog.getByRole("textbox", { name: "Back", exact: true });
  await front.fill(question);
  await back.fill("A different viewing angle.");
  const summary = dialog.getByRole("button", { name: /matching notes?/ });
  await summary.getByText("1 matching note").click();
  await dialog.locator(".duplicate-record").getByText("Astronomy", { exact: true }).waitFor();
  assert.equal(await back.innerText(), "A different viewing angle.");
  await chooseOption(setType, { label: "Basic (and reversed card)" });
  await front.fill(question);
  const { databasePath } = await engine.call("collectionReadContext", {});
  const opts = await readCreationOptions(databasePath);
  const reverse = opts.models.find((m) => m.name === "Basic (and reversed card)")!;
  assert.equal(
    (
      await readEditorDuplicates(databasePath, {
        modelId: reverse.id,
        firstField: question,
        index: 0,
      })
    ).total,
    0,
  );
  await chooseOption(setType, { label: "Basic" });
  await summary.waitFor();
  assert.equal(await back.innerText(), "A different viewing angle.");
  await dialog.getByRole("button", { name: "Add note", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  await chooseOption(setType, { label: "Basic" });
  await front.fill(question);
  await summary.getByText("2 matching notes").click();
  await dialog.getByRole("button", { name: "Next matching note" }).click();
  await dialog.locator(".duplicate-record").getByText("A different viewing angle.").waitFor();
  await dialog.getByRole("button", { name: "Previous matching note" }).click();
  await dialog.getByText("Note 1 of 2").waitFor();
  await front.fill("A distinct question");
  await summary.waitFor({ state: "detached" });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await dialog.getByRole("button", { name: "Discard changes" }).click();
}
