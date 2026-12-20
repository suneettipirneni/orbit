import { rendererCoverage, electronEntry } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { parsePatch, writePatch } from "@orbit/contracts";
import { openCollection } from "../../../packages/anki-core/src/index.ts";

const dir = await mkdtemp(join(tmpdir(), "orbit-lecture-"));
const profile = join(dir, "profiles", "User 1");
const output = process.env.ORBIT_STUDY_EVIDENCE;
await mkdir(profile, { recursive: true });
const file = join(dir, "Renal physiology.ankipatch");
const incoming = join(dir, "Glomerular filtration.antipatch");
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
    cardIds: rows.slice(0, 3).map((r) => Number(r[0])),
    mode: "SUSPEND",
  });
  core.close();
  const patch = rows.map((r, i) => ({ note_guid: String(r[1]), card_ord: 0, suspended: i === 4 }));
  await writeFile(
    incoming,
    writePatch([...patch, { note_guid: "unavailable", card_ord: 0, suspended: false }], true),
  );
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
          new URL(r.url()).pathname,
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
      await button("Study sets").click();
      await button("New set").waitFor();
      await capture("sets-empty");
      await button("New set").click();
      await page.getByText(/Check cards, then choose/).waitFor();
      await page.getByRole("grid", { name: "Cards", exact: true }).waitFor();
      console.log(await page.title(), new URL(page.url()).origin);
      const checks = page.locator("tr[data-browser-row]").getByRole("checkbox");
      await checks.nth(0).click();
      await checks.nth(1).click();
      await checks.nth(3).click();
      await button("Add to set").click();
      await page.getByLabel("Set name", { exact: true }).fill("Renal physiology");
      await button("Create set").click();
      await button("Share all").waitFor();
      await page.getByText("3 matching cards", { exact: true }).waitFor();
      await capture("study-set");
      await app.evaluate(({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      }, file);
      await button("Share all").click();
      await button("Save file…").click();
      await page.getByText(/Shared 3 cards/).waitFor();
      assert.deepEqual(
        parsePatch(await readFile(file, "utf8")).map((r) => r.suspended),
        [false, false, false],
      );
      await app.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      }, incoming);
      await button("Import").click();
      await button("Unsuspend 3").waitFor();
      const grid = page.getByRole("grid", { name: "Study set cards" });
      await grid.getByRole("columnheader", { name: "Change" }).waitFor();
      await grid.getByRole("checkbox", { name: "Missing" }).waitFor();
      assert.equal(await grid.getByRole("checkbox", { name: "Missing" }).isDisabled(), true);
      await capture("patch-review");
      const first = grid.locator("tbody [data-column=question] button").first();
      await first.press("ArrowDown");
      assert.ok(
        await grid
          .locator("tbody [data-column=question] button")
          .nth(1)
          .evaluate((el) => el === document.activeElement),
      );
      await page.keyboard.press("Space");
      await button("Unsuspend 2").waitFor();
      await page.keyboard.press("Space");
      await button("Unsuspend 3").waitFor();
      await button("Missing · 1").click();
      await grid.getByRole("checkbox", { name: "Missing" }).waitFor();
      await button("All · 7").click();
      await grid.getByRole("button", { name: "Sort by due" }).click();
      await grid.locator('th[aria-sort="ascending"]').waitFor();
      await page
        .getByRole("dialog")
        .getByRole("checkbox", { name: /^Unsuspend/ })
        .first()
        .click();
      await page.setViewportSize({ width: 390, height: 760 });
      await capture("compact-review");
      await page.getByLabel("Study set name").fill("Saved on apply");
      await page.getByRole("checkbox", { name: "Keep set when applying" }).click();
      await button("Unsuspend 2").click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByRole("treeitem", { name: "Saved on apply" }).waitFor();
      await button("Import").click();
      await button("Unsuspend 1").waitFor();
      await button("Save set").click();
      await page.getByRole("treeitem", { name: "Glomerular filtration" }).waitFor();
      await page.getByRole("treeitem", { name: "Glomerular filtration" }).click();
      await page.getByText("6 matching cards", { exact: true }).waitFor();
      await page
        .getByRole("grid", { name: "Cards", exact: true })
        .getByRole("checkbox", { name: "Select loaded cards" })
        .click();
      await button("More").click();
      await page.getByRole("menuitem", { name: "Unsuspend cards", exact: true }).click();
      await page.getByText("Unsuspended 1 card.", { exact: true }).waitFor();
      await page.getByRole("treeitem", { name: "Today", exact: true }).click();
      await page.getByRole("treeitem", { name: "Unsuspended today" }).click();
      await page.getByText("1 matching card", { exact: true }).waitFor();
      await capture("recent");
      await button("Time range").click();
      await button("Show cards").click();
      await button("Study").click();
      await page.getByText("Uses the current results", { exact: false }).waitFor();
      await capture("set-study");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(350);
      await button("Study sets").click();
      const find = page.getByRole("searchbox", { name: "Search sets" });
      await find.waitFor();
      await capture("sets-library");
      if (output) {
        await page.emulateMedia({ colorScheme: "dark" });
        await capture("sets-dark");
        await page.emulateMedia({ colorScheme: "light" });
      }
      await button("Open file…").click();
      await page.getByRole("dialog", { name: "Review study set" }).waitFor();
      await button("Cancel").click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page.setViewportSize({ width: 390, height: 760 });
      await capture("sets-compact");
      await find.fill("renal");
      const exported = join(dir, "Shared lecture");
      await app.evaluate(({ dialog }, path) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path + ".ankipatch"] });
      }, exported);
      await button("Share Renal physiology").click();
      await page.getByText(/Shared Renal physiology in Shared lecture\.ankipatch/).waitFor();
      assert.deepEqual(
        parsePatch(await readFile(exported + ".ankipatch", "utf8")),
        parsePatch(await readFile(file, "utf8")),
      );
      await button("Open file…").click();
      await button("All · 3").waitFor();
      assert.equal(await page.getByLabel("Study set name").inputValue(), "Shared lecture");
      await button("Cancel").click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page.getByRole("button", { name: /^Renal physiology/ }).click();
      await button("Share all").waitFor();
      await page.getByText("3 matching cards", { exact: true }).waitFor();
      await page.setViewportSize({ width: 1280, height: 800 });
      await button("Study sets").click();
      await page.getByRole("button", { name: /^Unsuspended today/ }).click();
      await button("Time range").waitFor();
      await page.getByText("1 matching card", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
      console.log("Study set round trip passed.");
    } catch (error) {
      await capture("study-failure");
      console.log((await page.locator("body").innerText()).slice(-1200));
      throw error;
    }
  } finally {
    await app.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
