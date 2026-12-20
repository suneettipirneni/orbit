import { rendererCoverage, electronEntry } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { openCollection } from "../../../packages/anki-core/src/index.ts";

const dir = await mkdtemp(join(tmpdir(), "orbit-lecture-"));
const profile = join(dir, "profiles", "User 1");
const output = process.env.ORBIT_STUDY_EVIDENCE;
await mkdir(profile, { recursive: true });
try {
  const core = openCollection(join(profile, "collection.anki2"), { create: true });
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  for (const front of [
    "What determines net filtration pressure?",
    "Where is renin released?",
    "Which cells form the filtration slits?",
    "What does the macula densa detect?",
    "How is filtration fraction calculated?",
    "Where is most filtered water reabsorbed?",
  ]) {
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [front, "Example answer"];
    core.invoke("AddNote", { note, deckId: 1 });
  }
  const rows = core.query(
    "SELECT c.id,n.guid FROM cards c JOIN notes n ON c.nid=n.id ORDER BY c.id DESC",
  );
  core.invoke("BuryOrSuspendCards", {
    cardIds: rows.map((r) => Number(r[0])),
    mode: "SUSPEND",
  });
  const store = studySetStore(core, "User 1", "test");
  const browser = store.tracked("Browser");
  const now = Date.now,
    end = now(),
    start = store.routes.timeMachine().today;
  const ids = rows.map((r) => Number(r[0]));
  try {
    for (const [index, part] of [
      0.08, 0.12, 0.18, 0.27, 0.29, 0.33, 0.35, 0.38, 0.42, 0.47, 0.59, 0.72, 0.74, 0.76, 0.82,
      0.85, 0.9, 0.92,
    ].entries()) {
      Date.now = () => Math.round(start + part * (end - start));
      browser.invoke("SetFlag", { cardIds: ids.slice(0, (index % 5) + 1), flag: (index % 6) + 1 });
      if (index === 6) browser.invoke("RestoreBuriedAndSuspendedCards", { cids: ids.slice(0, 2) });
      if (index === 10)
        browser.invoke("AddNoteTags", {
          noteIds: core.query("select id from notes").flat(),
          tags: "renal",
        });
      if (index === 15) browser.invoke("RestoreBuriedAndSuspendedCards", { cids: ids.slice(2, 5) });
      if (index === 14 || index === 17) {
        const nid = core.query("SELECT nid FROM cards WHERE id=?", [ids[1]])[0][0];
        const note = core.invoke<{ fields: string[] }>("GetNote", { nid });
        note.fields[0] =
          index === 14
            ? "How is the filtration fraction calculated?"
            : "How is filtration fraction measured?";
        store.tracked("Editor").invoke("UpdateNotes", { notes: [note] });
      }
      if (index === 17)
        store.routes.editStudySet({
          action: "create",
          ids: ids.slice(1, 4),
          name: "Filtration",
          collectionId: "test",
        });
    }
  } finally {
    Date.now = now;
    store.close();
    core.close();
  }
  const app = await _electron.launch({
    executablePath: createRequire(import.meta.url)("electron"),
    args: [electronEntry],
    env: { ...process.env, ORBIT_DATA_DIR: join(dir, "profiles") } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(8500);
    const errors: string[] = [];
    page.on("response", async (r) => {
      if (r.status() >= 400)
        console.log(
          "API error",
          r.request().postDataJSON()?.command,
          await r.text().catch(() => "closed"),
        );
    });
    page.on("console", (m) => {
      if (["warning", "error"].includes(m.type())) console.log(m.type(), m.text().slice(0, 200));
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const capture = async (name: string) => {
      if (output) {
        await page.waitForTimeout(250);
        await page.screenshot({ scale: "css", path: join(output, name + ".png") });
      }
    };
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    try {
      await button("Time Machine").click();
      console.log(await page.title(), new URL(page.url()).origin);
      const grid = page.getByRole("table", { name: "Recorded changes" });
      await grid.waitFor();
      await capture("time-machine");
      if (output) {
        await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
        await capture("time-dark");
        await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
      }
      await button("Filters").click();
      const filters = page.getByRole("dialog", { name: "Filters" });
      const pick = async (name: string, label: string) => {
        await filters.getByLabel(name, { exact: true }).last().click();
        await page
          .getByRole("option", { name: label, exact: true })
          .filter({ visible: true })
          .click();
        await page.getByRole("listbox").waitFor({ state: "hidden" });
      };
      await pick("Column", "Event count");
      await pick("Operator", "Greater than");
      await filters.getByLabel("Value", { exact: true }).fill("1");
      await button("Condition group").click();
      await pick("Column", "Tag");
      await filters.getByPlaceholder("Find a tag").fill("renal");
      await page.getByRole("option", { name: "renal", exact: true }).click();
      await filters.getByRole("button", { name: "Condition", exact: true }).first().click();
      await pick("Column", "Source");
      await pick("Value", "Editor");
      await capture("time-filter-dialog");
      await button("Apply filters").click();
      await page.mouse.move(0, 0);
      await button("Browse 1 card").waitFor();
      assert.equal(await grid.locator(".tm-entry").count(), 1);
      const chips = page.locator(".tm-search .search-chip");
      assert.equal(await chips.count(), 3);
      await capture("time-filtered");
      const fieldEdit = grid.getByRole("button", {
        name: /^Front · How is filtration fraction measured/,
      });
      await fieldEdit.click();
      const comparison = grid.locator(".tm-compare");
      assert.equal(await comparison.locator("del").innerText(), "calculated");
      assert.equal(await comparison.locator("ins").innerText(), "measured");
      await grid.getByText(/2 events · Last via Editor/).waitFor();
      await page.mouse.move(0, 0);
      const history = grid.getByRole("list", { name: "Change history" });
      const steps = history.getByRole("listitem");
      await history.waitFor();
      assert.equal(await steps.count(), 2);
      assert.equal((await steps.first().locator("ins").innerText()).trim(), "the");
      assert.equal((await steps.last().locator("ins").innerText()).trim(), "measured");
      await capture("time-word-diff");
      await grid.getByRole("button", { name: /Whole card/ }).click();
      await page.mouse.move(0, 0);
      await steps.nth(3).waitFor();
      await capture("time-whole");
      await button("Later steps").click();
      await grid.getByText(/^5–8 of/).waitFor();
      await button("Earlier steps").click();
      await button("This change").click();
      await steps.nth(1).locator("ins").waitFor();
      await page.emulateMedia({ colorScheme: "dark" });
      await capture("time-steps-dark");
      await page.emulateMedia({ colorScheme: "light" });
      await page.setViewportSize({ width: 320, height: 760 });
      await page.mouse.move(0, 0);
      await history.scrollIntoViewIfNeeded();
      await capture("time-steps-small");
      assert(await page.locator(".tm-explorer").evaluate((el) => el.scrollWidth <= el.clientWidth));
      await page.setViewportSize({ width: 1280, height: 800 });
      await fieldEdit.click();
      await history.waitFor({ state: "hidden" });
      await button("Filters (3)").click();
      await button("Clear filters").click();
      await button("Apply filters").click();
      await button("Browse 6 cards").waitFor();
      const search = page.getByRole("searchbox", { name: "Search changes" });
      await search.fill("tag:renal source:Ed");
      await page.getByRole("option", { name: "Editor", exact: true }).click();
      await search.press("Enter");
      await button("Browse 1 card").waitFor();
      assert.equal(await chips.count(), 2);
      await button("Remove Source Editor").click();
      await button("Browse 6 cards").waitFor();
      assert.equal(await chips.count(), 1);
      await button("Clear search").click();
      await button("All · 21").waitFor();
      const divider = grid.getByRole("separator", { name: "Resize Change", exact: true });
      const changeHeader = grid.locator('thead [data-column="change"]');
      const width = await changeHeader.evaluate((el) => el.getBoundingClientRect().width);
      await divider.press("ArrowRight");
      assert.equal(
        await changeHeader.evaluate((el) => el.getBoundingClientRect().width),
        width + 8,
      );
      const aligned = () =>
        grid.evaluate((table) => {
          const headers = Array.from(table.querySelectorAll("thead th"));
          const cells = Array.from(table.querySelectorAll("tbody tr:first-child > *"));
          return (
            headers.length === cells.length &&
            headers.every((header, i) => {
              const a = header.getBoundingClientRect(),
                b = cells[i].getBoundingClientRect();
              return Math.abs(a.left - b.left) < 1 && Math.abs(a.right - b.right) < 1;
            })
          );
        });
      assert(await aligned(), "Headers should track resized cells");
      await divider.dblclick();
      assert.equal(await changeHeader.evaluate((el) => el.getBoundingClientRect().width), width);
      const disclosure = grid.locator("tbody button").first();
      await disclosure.press("ArrowRight");
      await button("Open card").waitFor();
      await disclosure.press("ArrowLeft");
      await button("Open card").waitFor({ state: "hidden" });
      await button("Calendar").click();
      await page.getByRole("dialog", { name: "Select dates" }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog", { name: "Select dates" }).waitFor({ state: "hidden" });
      await button("Unsuspended · 5").click();
      await button("Browse 5 cards").waitFor();
      await grid.getByRole("button").first().click();
      await button("Open card").waitFor();
      await capture("time-detail");
      const endHandle = page.getByRole("slider", { name: "End of comparison" });
      const prior = Number(await endHandle.inputValue());
      await endHandle.press("ArrowLeft");
      assert.equal(Number(await endHandle.inputValue()), prior - 1000);
      await button("Reset").click();
      await button("Previous batch").click();
      await button("Next batch").click();
      await button("Calendar").click();
      const day = (value: number) =>
        page.locator('[data-day="' + new Date(value).toLocaleDateString() + '"]');
      await day(end).click();
      await capture("time-calendar");
      await button("Compare").click();
      await button("Browse 5 cards").waitFor();
      await button("Calendar").click();
      const earlier = new Date(end);
      earlier.setDate(earlier.getDate() - 6);
      if (earlier.getMonth() !== new Date(end).getMonth())
        await page.locator(".tm-calendar .rdp-button_previous").click();
      await day(+earlier).click();
      if (earlier.getMonth() !== new Date(end).getMonth())
        await page.locator(".tm-calendar .rdp-button_next").click();
      await day(end).click();
      assert.equal(await day(end).getAttribute("data-range-end"), "true");
      if (earlier.getMonth() === new Date(end).getMonth())
        assert.equal(await day(+earlier).getAttribute("data-range-start"), "true");
      await capture("time-week");
      await button("Compare").click();
      await button("Browse 5 cards").waitFor();
      await button("Today").click();
      await button("Calendar").click();
      await button("Compare").click();
      await button("Browse 5 cards").waitFor();
      await page.setViewportSize({ width: 390, height: 760 });
      await page.getByLabel("Change type", { exact: true }).click();
      await page.getByRole("option", { name: /^Flag ·/ }).click();
      await grid.getByRole("button").first().waitFor();
      await page.getByLabel("Change type", { exact: true }).click();
      await page.getByRole("option", { name: /^Unsuspended ·/ }).click();
      await button("Browse 5 cards").waitFor();
      await capture("time-compact");
      assert(await page.locator(".tm-explorer").evaluate((el) => el.scrollWidth <= el.clientWidth));
      await button("Calendar").click();
      await capture("time-calendar-compact");
      await button("Cancel").click();
      await page.setViewportSize({ width: 320, height: 700 });
      await capture("time-narrow");
      const labels = page.locator(
        '.tm-change-select [data-slot="select-value"], .tm-secondary .tm-value > span',
      );
      assert(
        await labels.evaluateAll(
          (nodes) => nodes.length > 1 && nodes.every((el) => el.scrollWidth <= el.clientWidth),
        ),
        "Compact state labels should fit",
      );
      assert(await page.locator(".tm-explorer").evaluate((el) => el.scrollWidth <= el.clientWidth));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByRole("button", { name: /^All events/ }).click();
      const track = await page.locator(".tm-track").boundingBox();
      assert.ok(track);
      const grip = (side: string) => page.locator('.tm-grip[data-handle="' + side + '"]');
      const dragGrip = async (side: string, delta: number) => {
        const start = await grip(side).boundingBox();
        assert.ok(start);
        const x = start.x + start.width / 2,
          y = start.y + start.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + delta, y, { steps: 5 });
        await page.mouse.up();
        const after = await grip(side).boundingBox();
        assert.ok(
          after && Math.abs(after.x - start.x - delta) < 2,
          side + " grip should follow the pointer",
        );
      };
      await page.mouse.click(track.x + track.width * 0.35, track.y + 10);
      const left = await grip("from").boundingBox(),
        right = await grip("to").boundingBox();
      assert.ok(left && right && left.x + left.width <= right.x, "Handles should stay separated");
      await dragGrip("from", -75);
      await dragGrip("to", 100);
      await button("Reset").click();
      await page.mouse.move(track.x + track.width * 0.25, track.y + 14);
      await page.mouse.down();
      await page.mouse.move(track.x + track.width * 0.52, track.y + 14, { steps: 5 });
      await page.mouse.up();
      await button("Browse 2 cards").waitFor();
      await page.mouse.move(0, 0);
      await capture("time-handles");
      await button("Zoom in").click();
      await page.mouse.move(0, 0);
      await button("Browse 2 cards").waitFor();
      await capture("time-range");
      await button("Add to study set").click();
      await page.getByLabel("Set name").fill("From the timeline");
      await button("Create set").click();
      await page.getByText(/Saved 2 cards/).waitFor();
      await button("Browse 2 cards").click();
      await page.getByRole("searchbox", { name: "Search cards" }).waitFor();
      assert.equal(await page.getByRole("searchbox", { name: "Search cards" }).inputValue(), "");
      await page.getByText("2 matching cards", { exact: true }).waitFor();
      await page.getByRole("treeitem", { name: "From the timeline" }).waitFor();
      await button("Study sets").click();
      await button("View history for Filtration").click();
      await button("Unsuspended · 3").waitFor();
      await button("Browse 3 cards").waitFor();
      await button("Today").click();
      await button("Browse 3 cards").waitFor();
      await capture("time-scoped");
      await page.getByLabel("Study set scope").click();
      await page.getByRole("option", { name: "From the timeline", exact: true }).click();
      await button("Unsuspended · 2").click();
      await button("Browse 2 cards").waitFor();
      await button("Add to study set").click();
      await page.getByLabel("Destination set").click();
      await page.getByRole("option", { name: /^Filtration/ }).click();
      await page.getByText("1 card to add · 1 already in this set").waitFor();
      await capture("time-add");
      await button("Add cards").click();
      await page.getByText(/Added 1 card to Filtration/).waitFor();
      await button("View history").click();
      await button("Unsuspended · 4").waitFor();
      await button("Add to study set").click();
      await page.getByLabel("Destination set").click();
      await page.getByRole("option", { name: /^Filtration/ }).click();
      await page.getByText("All matching cards are already in this set.").waitFor();
      assert(await button("Add cards").isDisabled());
      await button("Cancel").click();
      await button("Study sets").click();
      await page.getByRole("button", { name: /^Filtration 4 cards/ }).waitFor();
      assert.deepEqual(errors, []);
      console.log("Time Machine passed.");
    } catch (error) {
      await capture("time-failure");
      console.log((await page.locator("body").innerText()).slice(-1200));
      throw error;
    }
  } finally {
    await app.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
