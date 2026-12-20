import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { seedModeSelection } from "../../../packages/collection/test/fixtures/preview-pages.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-mode-selection-"));
try {
  await mkdir(join(profile, "User 1"));
  const path = join(profile, "User 1", "collection.anki2");
  seedModeSelection(path);
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    await page.waitForLoadState();
    await page.evaluate(() => {
      localStorage.setItem(
        "orbit.browser.sort.cards",
        JSON.stringify({ column: "noteFld", direction: "asc" }),
      );
      localStorage.setItem(
        "orbit.browser.sort.notes",
        JSON.stringify({ column: "noteFld", direction: "desc" }),
      );
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Card browser").click();
    const row = page.locator("tbody tr[data-browser-row]").filter({ has: button("Specimen 00") });
    await button("Specimen 00").click();
    await row.getByRole("checkbox").check();
    await button("Notes").click();
    await page.getByRole("table", { name: "Notes", exact: true }).waitFor();
    await page
      .locator("tr[data-inspected]")
      .getByRole("button", { name: "Specimen 00", exact: true })
      .waitFor();
    assert.ok(
      (await page.locator("tbody tr[data-browser-row]").count()) < 50,
      "Virtual window is bounded",
    );
    assert.equal(await row.getByRole("checkbox").isChecked(), true);
    await button("Cards").click();
    await page.getByRole("grid", { name: "Cards", exact: true }).waitFor();
    await page
      .locator("tr[data-inspected]")
      .getByRole("button", { name: "Specimen 00", exact: true })
      .waitFor();
    assert.ok(
      (await page.locator("tbody tr[data-browser-row]").count()) < 50,
      "Only the visible window is mounted",
    );
    assert.equal(await row.getByRole("checkbox").isChecked(), true);
    const search = page.getByRole("searchbox", { name: "Search cards", exact: true });
    await search.fill('"Sibling specimen"');
    await search.press("Enter");
    await button("Sibling specimen").waitFor();
    const sibling = page
      .locator("tbody tr[data-browser-row]")
      .filter({ has: button("Sibling specimen") });
    await sibling.getByRole("checkbox").check();
    await button("Sibling specimen").click();
    await button("Notes").click();
    await page.getByRole("table", { name: "Notes", exact: true }).waitFor();
    assert.equal(await page.locator('tbody [role="checkbox"][aria-checked="true"]').count(), 1);
    await button("Cards").click();
    await page.getByRole("grid", { name: "Cards", exact: true }).waitFor();
    await button("Sibling answer").waitFor();
    assert.equal(await page.locator('tbody [role="checkbox"][aria-checked="true"]').count(), 2);
    await search.fill('"Sibling specimen" card:1');
    await search.press("Enter");
    await button("Sibling answer").waitFor({ state: "hidden" });
    await sibling.getByRole("checkbox").check();
    await button("Notes").click();
    await page.getByRole("table", { name: "Notes", exact: true }).waitFor();
    await button("Cards").click();
    await page.getByRole("grid", { name: "Cards", exact: true }).waitFor();
    assert.equal(await page.locator("tbody tr[data-browser-row]").count(), 1);
    assert.equal(await page.locator('tbody [role="checkbox"][aria-checked="true"]').count(), 1);
  } finally {
    await app.close();
  }
  console.log(
    "Mode switches preserve checked identities, sibling expansion, inspected rows and sorted pages.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
