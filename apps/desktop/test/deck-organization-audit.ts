import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyDeckOrganization(page: Page, engine: { call: Call }) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const { id: parent } = await engine.call("createDeck", { name: "Courses" });
  const { id: child } = await engine.call("createDeck", { name: "Astronomy::Stars" });
  await engine.call("createDeck", { name: "Courses::Languages" });
  await page.reload();
  await button("Collapse Courses").click();
  const search = page.getByRole("searchbox", { name: "Find deck" });
  await search.fill("Astronomy");
  await button("Astronomy").click();
  await button("Organize deck").click();
  const name = page.getByLabel("Deck name", { exact: true }),
    select = page.getByLabel("Parent deck", { exact: true });
  assert.equal(await name.inputValue(), "Astronomy");
  assert.ok(await button("Save changes").isDisabled());
  assert.equal(
    await select.getByRole("option", { name: "Orbital mechanics", exact: true }).count(),
    0,
  );
  assert.equal(await select.locator('option[value="' + child + '"]').count(), 0);
  await name.fill("Courses");
  await button("Save changes").click();
  await page
    .getByRole("alert")
    .getByText("A deck with this name already exists in that location.")
    .waitFor();
  await name.fill("Sky maps");
  await chooseOption(select, String(parent));
  await page.getByText("Courses / Sky maps", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 640 });
  const drawer = page.getByRole("dialog", { name: "Organize deck" });
  await drawer.getByText("1 subdeck in this branch").waitFor();
  assert.equal(await name.inputValue(), "Sky maps");
  await button("Save changes").click();
  await page.getByText("Saved Courses::Sky maps.").waitFor();
  assert.ok((await page.getByRole("dialog").count()) === 0);
  await button("Sky maps").waitFor();
  assert.equal(await search.inputValue(), "");
  const updated = (await engine.call("library", {})).decks;
  const moved = updated.find((d) => d.name === "Sky maps")!;
  assert.equal(moved.parentId, parent);
  assert.equal(updated.find((d) => d.id === child)?.parentId, moved.id);
  await button("Undo").click();
  await page.getByText("Deck change undone.").waitFor();
  assert.equal(
    (await engine.call("library", {})).decks.find((d) => d.id === moved.id)?.name,
    "Astronomy",
  );
  await page.setViewportSize({ width: 1360, height: 820 });
}
