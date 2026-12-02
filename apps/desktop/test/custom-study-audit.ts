import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyCustomStudy(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Geography").click();
  await button("Custom study").click();
  await page.getByLabel("Adjust limit by", { exact: true }).fill("2");
  await button("Apply limit").click();
  await page.getByText("Today’s limit updated").waitFor();
  await button("Undo").click();
  await page.getByText("Custom study undone").waitFor();
  await button("Done").click();
  await button("Custom study").click();
  await chooseOption(page.getByLabel("Study mode"), "forgotten");
  await button("Create session").click();
  await page.getByRole("alert").filter({ hasText: "No cards matched" }).waitFor();
  await chooseOption(page.getByLabel("Study mode"), "cram");
  await chooseOption(page.getByLabel("Card state"), "all");
  await page.getByLabel("Card limit", { exact: true }).fill("3");
  await chooseOption(page.getByLabel("Rule for landforms"), "include");
  const tagSearch = page
    .locator('[data-slot="input-group"]')
    .getByRole("searchbox", { name: "Find tag" });
  await tagSearch.fill("missing");
  await page.getByText("No matching tags.").waitFor();
  await page.setViewportSize({ width: 320, height: 640 });
  const drawer = page.getByRole("dialog", { name: "Custom study" });
  await drawer.getByText("Include landforms").waitFor();
  assert.equal(await drawer.getByRole("searchbox", { name: "Find tag" }).inputValue(), "missing");
  await drawer.getByRole("searchbox", { name: "Find tag" }).fill("");
  const body = drawer.locator(".drawer-body");
  assert.ok(
    await body.evaluate((el) => el.scrollWidth === el.clientWidth),
    "tag rules fit the compact drawer",
  );
  await button("Create session").click();
  await drawer.getByText("3 cards in this session.").waitFor();
  await button("Undo").click();
  await drawer.getByText("Custom study undone").waitFor();
  await button("Done").click();
  await page.setViewportSize({ width: 1360, height: 820 });
  assert.equal(await button("Custom Study Session").count(), 0);
}
