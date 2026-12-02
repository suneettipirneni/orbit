import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyReplace(page: Page, engine: { call: Call }) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Notes").click();
  await page.getByText("6 matching notes", { exact: true }).waitFor();
  await button("Search options").click();
  await page.getByRole("menuitem", { name: "Find and replace…", exact: true }).click();
  const apply = () => page.locator("button[form=replace-form]").click();
  await chooseOption(page.getByLabel("Field", { exact: true }), "field:Front");
  await page.getByLabel("Find", { exact: true }).fill("sidereal");
  await page.getByLabel("Replace with").fill("stellar");
  await apply();
  await page.getByText("Updated 1 note.", { exact: true }).waitFor();
  const count = (query: string) =>
    engine.call("browseNotes", { scope: "all", query, page: 0 }).then((res) => res.total);
  assert.equal(await count('"Front:*stellar year*"'), 1);
  await button("Undo").click();
  await page.getByText("Find and replace undone.").waitFor();
  const notes = page.getByRole("table", { name: "Notes" });
  await notes.locator("tbody [role=checkbox]").first().check();
  await button("Search options").click();
  await page.getByRole("menuitem", { name: "Find and replace…", exact: true }).click();
  await chooseOption(page.getByLabel("Field", { exact: true }), "tags");
  await page.getByRole("checkbox", { name: "Regular expression", exact: true }).check();
  await page.getByLabel("Find", { exact: true }).fill("(");
  await apply();
  await page.locator("#replace-form [role=alert]").waitFor();
  await page.getByLabel("Find", { exact: true }).fill("^landforms$");
  await page.getByLabel("Replace with").fill("landscape");
  await page.setViewportSize({ width: 320, height: 640 });
  const dialog = page.getByRole("dialog", { name: "Find and replace" });
  assert.equal(
    await dialog.getByLabel("Field", { exact: true }).getAttribute("data-value"),
    "tags",
  );
  assert.equal(
    await dialog.getByLabel("Scope", { exact: true }).getAttribute("data-value"),
    "selection",
  );
  assert.ok(
    await dialog.locator(".drawer-body").evaluate((el) => el.scrollWidth === el.clientWidth),
  );
  await apply();
  await page.getByText("Updated 1 note.", { exact: true }).waitFor();
  assert.equal(await count("tag:landscape"), 1);
  await button("Undo").click();
  await page.getByText("Find and replace undone.").waitFor();
  assert.equal(await count("tag:landscape"), 0);
}
