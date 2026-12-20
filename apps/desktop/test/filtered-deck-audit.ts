import { rendererCoverage } from "./renderer-coverage.ts";
import { verifyStudySearch } from "./browser-study-search.ts";
import { chooseOption } from "./choose-option.ts";
import { verifyDeckDeletion } from "./deck-deletion-audit.ts";
import { verifyReplace } from "./replace-audit.ts";
import { verifyCustomStudy } from "./custom-study-audit.ts";
import { verifyDeckOrganization } from "./deck-organization-audit.ts";
import { verifyDensity } from "./density-audit.ts";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listen } from "@orbit/api";
import { startWorkspaceEngine } from "@orbit/collection";
import { root, python } from "@orbit/collection/test-engine";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const dir = await mkdtemp(join(tmpdir(), "orbit-filter-")),
  file = join(dir, "collection.anki2");
execFileSync(python, [join(root, "apps/desktop/test/fixtures/filtered_collection.py"), file]);
const engine = startWorkspaceEngine({ databasePath: file, profile: "Web workspace", create: true });
try {
  const server = await listen(engine.call, false);
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1360, height: 820 } });
      await using _coverage = await rendererCoverage(page);
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      await page.goto(server.url);
      await verifyStudySearch(
        page,
        (await engine.call("filteredOptions", { deckId: 0 })).draft.terms[0].search,
      );
      await button("New deck").click();
      await button("Create a filtered deck…").click();
      await page.getByLabel("Deck name", { exact: true }).fill("Orbital mechanics");
      await chooseOption(page.getByLabel("Load saved query for search expression"), {
        label: "Astronomy review",
      });
      const query = page.getByRole("searchbox", { name: "Search expression", exact: true });
      const expression = await query.inputValue();
      await button("Save search expression").click();
      const saveQuery = page.locator('[data-slot="input-group"]').filter({
        has: page.getByRole("textbox", { name: "Saved query name" }),
      });
      await saveQuery.getByRole("textbox").fill("Orbit test query");
      await saveQuery.getByRole("button", { name: "Save", exact: true }).click();
      await saveQuery.waitFor({ state: "detached" });
      await query.fill("");
      await chooseOption(page.getByLabel("Load saved query for search expression"), {
        label: "Orbit test query",
      });
      assert.equal(await query.inputValue(), expression);
      await query.fill("(");
      await button("Preview cards").click();
      await page.getByRole("alert").waitFor();
      await query.fill(expression);
      await chooseOption(page.getByLabel("Sort order", { exact: true }), { label: "Order added" });
      await button("Preview cards").click();
      await page.getByText("9 eligible cards").waitFor();
      await page.getByRole("cell", { name: "An ellipse", exact: true }).waitFor();
      await page.screenshot({ path: join(dir, "filtered-deck-wide.png") });
      await button("Columns").click();
      await page.getByRole("menuitemcheckbox", { name: "Home deck" }).click();
      await page.keyboard.press("Escape");
      await page.getByRole("columnheader", { name: "Home deck" }).waitFor();
      await page.getByRole("checkbox", { name: "Use a second filter", exact: true }).check();
      await page.getByLabel("Second search expression", { exact: true }).fill("tag:vocabulary");
      await page.getByRole("checkbox", { name: "Use a second filter", exact: true }).uncheck();
      await page.getByRole("checkbox", { name: "Use a second filter", exact: true }).check();
      assert.equal(
        await page.getByLabel("Second search expression", { exact: true }).inputValue(),
        "tag:vocabulary",
      );
      await page.getByRole("switch", { name: "Reschedule after review", exact: true }).uncheck();
      await page.getByLabel("hard (s)").fill("120");
      await button("Preview cards").click();
      await page.getByText("10 eligible cards").waitFor();
      await page.setViewportSize({ width: 320, height: 740 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: join(dir, "filtered-deck-compact.png"), fullPage: true });
      await page.setViewportSize({ width: 1360, height: 820 });
      await button("Create filtered deck").click();
      await button("Edit filter").waitFor();
      await button("Empty deck").click();
      await page.waitForFunction(
        () =>
          document.querySelector("button:disabled") &&
          [...document.querySelectorAll("button:disabled")].some(
            (b) => b.textContent === "Empty deck",
          ) &&
          ![...document.querySelectorAll("button:disabled")].some(
            (b) => b.textContent === "Rebuild deck",
          ),
      );
      await button("Rebuild deck").click();
      await page.waitForFunction(() =>
        [...document.querySelectorAll("button:enabled")].some(
          (b) => b.textContent === "Empty deck",
        ),
      );
      await button("Edit filter").click();
      assert.equal(await page.getByLabel("hard (s)").inputValue(), "120");
      await page.getByLabel("Card limit", { exact: true }).fill("3");
      await button("Save and rebuild").click();
      await button("Edit filter").waitFor();
      assert.equal(
        (await engine.call("library", {})).decks.find((d) => d.name === "Orbital mechanics")?.total,
        4,
      );
      await verifyCustomStudy(page);
      await verifyDeckOrganization(page, engine);
      await verifyDeckDeletion(page, engine.call, dir);
      await verifyDensity(page, dir);
      await verifyReplace(page, engine);
      console.log(
        "Filtered builder, responsive preview, empty, rebuild and settings persistence verified.",
        dir,
      );
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
} finally {
  engine.close();
  await engine.closed;
}
