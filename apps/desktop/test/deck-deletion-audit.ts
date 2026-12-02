import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyDeckDeletion(page: Page, call: Call, directory: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const before = (await call("library", {})).decks;
  const deck = before.find((d) => d.name === "Astronomy")!;
  const children = before.filter((d) => d.parentId === deck.id);
  const cards = await call("browserMatchIds", {
    mode: "cards",
    scope: "all",
    query: "deck:Astronomy",
  });
  await page.reload();
  await button("Astronomy").click();
  await button("Delete deck").click();
  const panel = page.getByRole("complementary", { name: "Delete Astronomy? details" });
  await panel.getByText("Collection changes").waitFor();
  for (const child of children) await panel.getByText(child.name, { exact: true }).waitFor();
  assert.equal(
    await panel.locator("dl > div").first().locator("dd").first().innerText(),
    String(cards.length),
  );
  await page.screenshot({ path: join(directory, "delete-deck-wide.png"), scale: "css" });
  await panel.getByRole("button", { name: "Cancel" }).click();
  assert.equal((await call("library", {})).decks.length, before.length);
  await button("Delete deck").click();
  await page.setViewportSize({ width: 390, height: 640 });
  const drawer = page.getByRole("dialog", { name: "Delete Astronomy?" });
  await drawer.getByText("Collection changes").waitFor();
  const confirm = drawer.getByRole("button", { name: "Delete deck" });
  await page.screenshot({ path: join(directory, "delete-deck-compact.png"), scale: "css" });
  await confirm.click();
  await page.getByText("Deleted Astronomy.", { exact: true }).waitFor();
  assert.ok(
    !(await call("library", {})).decks.some(
      (d) => d.id === deck.id || children.some((c) => c.id === d.id),
    ),
  );
  await button("Undo").click();
  await page.getByText("Restored Astronomy.", { exact: true }).waitFor();
  assert.deepEqual(
    (
      await call("browserMatchIds", { mode: "cards", scope: "all", query: "deck:Astronomy" })
    ).sort(),
    cards.sort(),
  );
  await page.setViewportSize({ width: 1360, height: 820 });
}
