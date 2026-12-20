import { rendererCoverage, electronEntry } from "./renderer-coverage.ts";
import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { python, root } from "@orbit/collection/test-engine";
import { inspectAnkiPackage } from "@orbit/anki-renderer/node";
import { verifyMediaFileActions } from "./media-file-actions.ts";
import { verifyMnemosyneTransfer } from "./mnemosyne-transfer.ts";
import { verifyBackupRestore } from "./electron-backup-restore.ts";
import { createRestoreStage } from "../src/collection-install.ts";
import { menuAction } from "./collection-history.ts";

const testRoot = await mkdtemp(join(tmpdir(), "orbit-ts-transfers-"));
const base = join(testRoot, "profiles"),
  profile = join(base, "User 1");
await mkdir(profile, { recursive: true });
const staging = join(base, ".electron", "import-staging");
const stale = join(staging, "input-A1b2C3");
await mkdir(stale, { recursive: true });
await writeFile(join(stale, "deck.apkg"), "interrupted import");
execFileSync(python, [
  join(root, "apps/desktop/test/fixtures/filtered_collection.py"),
  join(profile, "collection.anki2"),
  "--study-history",
]);
const abandonedRestore = await createRestoreStage(profile);
await mkdir(join(abandonedRestore, "incoming"));
await writeFile(join(abandonedRestore, "incoming", "collection.anki2"), "unapproved backup");
const media = join(profile, "collection.media");
await writeFile(join(media, "example.txt"), "exported media");
const packaged = process.argv.includes("--packaged");
const runtime = await _electron.launch({
  executablePath: packaged
    ? join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit")
    : createRequire(import.meta.url)("electron"),
  args: packaged ? [] : [electronEntry],
  env: { ...process.env, ORBIT_DATA_DIR: base } as Record<string, string>,
});
try {
  const page = await runtime.firstWindow();
  await using _coverage = await rendererCoverage(page);
  page.setDefaultTimeout(12000);
  await page.getByRole("heading", { name: "Study queue" }).waitFor();
  assert.deepEqual(await readdir(staging), [], "recover a previous interrupted import");
  await assert.rejects(readdir(abandonedRestore), { code: "ENOENT" });
  if (packaged) {
    await page.getByRole("figure", { name: "Scheduled reviews by day" }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(testRoot, "deck-library.png") });
    console.log("Packaged Library screenshot", join(testRoot, "deck-library.png"));
  }
  async function saveAs(
    format: string,
    file: string | null,
    legacy = false,
    entireCollection = false,
  ) {
    await runtime.evaluate(({ dialog, BrowserWindow }, path) => {
      dialog.showSaveDialog = async (parent) => {
        if (!(parent instanceof BrowserWindow))
          throw Error("Expected the workspace to own the save panel");
        return { canceled: !path, filePath: path || "" };
      };
    }, file);
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await chooseOption(page.getByRole("combobox", { name: "File type" }), format);
    if (entireCollection) {
      await chooseOption(page.getByRole("combobox", { name: "Scope", exact: true }), {
        label: "Entire collection",
      });
    }
    if (legacy) await page.getByText("Support older Anki versions", { exact: true }).click();
    await page.getByRole("button", { name: "Save as…" }).click();
  }
  async function selectImport(file: string) {
    await runtime.evaluate(({ dialog, BrowserWindow }, path) => {
      dialog.showOpenDialog = async (parent) => {
        if (!(parent instanceof BrowserWindow))
          throw Error("Expected the workspace to own the open panel");
        return { canceled: false, filePaths: [path] };
      };
    }, file);
  }
  const textFile = join(testRoot, "Satellites.tsv");
  const satellites = Array.from({ length: 22 }, (_, i) => `Satellite ${i + 1}\tCatalog ${i + 1}`);
  satellites[0] += " <img src='lunar phases.png'>";
  await writeFile(
    textFile,
    [
      "#separator:tab",
      "#html:true",
      "#notetype:Basic",
      "Smallest Galilean moon?\tEuropa",
      ...satellites,
    ].join("\n"),
  );
  await selectImport(textFile);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("heading", { name: "Import text file" }).waitFor();
  await page.getByText("Satellites.tsv", { exact: true }).waitFor();
  await page
    .getByRole("combobox", { name: "Front source column" })
    .getByText("Column 1", { exact: true })
    .waitFor();
  await writeFile(textFile, "Unreviewed replacement");
  await page.getByRole("button", { name: "Import notes" }).click();
  await page.getByRole("heading", { name: "Import complete" }).waitFor();
  await page.getByRole("button", { name: /^Added\s*23$/ }).click();
  await page.getByText("Smallest Galilean moon? · Europa", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Next Added results" }).click();
  await page.getByText("21–23 of 23", { exact: true }).waitFor();
  await page.getByText("Satellite 22 · Catalog 22", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Previous Added results" }).click();
  await page.getByText("Smallest Galilean moon? · Europa", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Done" }).click();
  assert.deepEqual(await readdir(staging), [], "release the text snapshot and paged receipt");
  const archive = join(testRoot, "Study.colpkg"),
    notes = join(testRoot, "Notes.txt");
  const cardFile = join(testRoot, "Study cards.txt");
  await saveAs("cards", cardFile);
  await page.getByRole("button", { name: "Done" }).click();
  const cardText = await readFile(cardFile, "utf8");
  assert.match(cardText, /^#separator:tab\n#html:true\n/);
  assert.doesNotMatch(cardText, /Smallest Galilean moon/);
  const allCards = join(testRoot, "All cards.txt");
  await saveAs("cards", allCards, false, true);
  await page.getByRole("button", { name: "Done" }).click();
  assert.match(await readFile(allCards, "utf8"), /Smallest Galilean moon\?\tEuropa/);
  assert.match(cardText, /orbital eccentricity/);
  await saveAs("notes", null);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await saveAs("notes", notes);
  await page.getByRole("button", { name: "Done" }).click();
  assert.match(await readFile(notes, "utf8"), /orbital eccentricity/);
  const partial = join(testRoot, "Notes");
  await saveAs("notes", partial);
  const replace = page.getByRole("dialog", { name: "Replace existing file?" });
  await replace.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Save as…" }).click();
  await replace.waitFor();
  await writeFile(notes, "external edit");
  await replace.getByRole("button", { name: "Replace file" }).click();
  await page.getByText("The destination file changed.", { exact: false }).waitFor();
  assert.equal(await readFile(notes, "utf8"), "external edit");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  for (const legacy of [false, true]) {
    const deckFile = join(testRoot, legacy ? "Astronomy-legacy.apkg" : "Astronomy.apkg");
    await saveAs("apkg", deckFile, legacy);
    await page.getByRole("button", { name: "Done" }).click();
    const exported = await inspectAnkiPackage(deckFile);
    assert.equal(exported.version, legacy ? 2 : 3);
    assert.equal(exported.counts.notes, 15);
    assert.equal(exported.counts.cards, 15);
    assert.equal(exported.counts.reviews, 0);
    assert.equal(exported.mediaFiles, 0);
  }
  await saveAs("colpkg", archive);
  await page.getByRole("button", { name: "Done" }).click();
  assert.ok((await inspectAnkiPackage(archive)).counts.notes > 10);
  const legacy = join(testRoot, "Legacy.colpkg");
  await saveAs("colpkg", legacy, true);
  await page.getByRole("button", { name: "Done" }).click();
  assert.deepEqual(
    (await inspectAnkiPackage(legacy)).counts,
    (await inspectAnkiPackage(archive)).counts,
  );
  // Capturing each export must preserve the open collection’s undo history.
  await page.getByRole("button", { name: "Card browser", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Search cards" });
  await search.fill('"Smallest Galilean moon?"');
  await search.press("Enter");
  await page.getByText("1 matching card", { exact: true }).waitFor();
  const importedCard = page
    .getByRole("grid")
    .getByRole("button", { name: "Smallest Galilean moon?", exact: true });
  await importedCard.waitFor();
  await menuAction(runtime, "undo", "Import");
  await page.getByText("0 matching cards", { exact: true }).waitFor();
  await importedCard.waitFor({ state: "detached" });
  await menuAction(runtime, "redo", "Import");
  await importedCard.waitFor();
  await page.getByRole("button", { name: "Deck library", exact: true }).click();
  // Distinguish replacement, local media preservation, and cancellation.
  await writeFile(join(media, "example.txt"), "later edit");
  await writeFile(join(media, "local.txt"), "local only");
  await selectImport(archive);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const prompt = page.getByRole("dialog", { name: "Replace collection?" });
  await prompt.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await readFile(join(media, "example.txt"), "utf8"), "later edit");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    prompt.getByRole("button", { name: "Replace collection" }).click(),
  ]);
  await page.getByRole("heading", { name: "Study queue" }).waitFor();
  assert.equal(await readFile(join(media, "example.txt"), "utf8"), "exported media");
  assert.equal(await readFile(join(media, "local.txt"), "utf8"), "local only");
  assert.ok((await readdir(join(profile, "backups"))).some((x) => x.endsWith(".colpkg")));
  const importedNotes = await verifyMnemosyneTransfer(page, testRoot, selectImport);
  // Read back an image through the active collection after replacement and import.
  const image = await readFile(join(root, "apps/desktop/test/fixtures/lunar-phases.png"), "base64");
  const preview = await page.evaluate(async (data) => {
    async function noteImage(input: { name: string; data?: string }) {
      const response = await fetch("/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + sessionStorage.getItem("orbit-session"),
        },
        body: JSON.stringify({ command: "noteImage", input }),
      });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    }
    const saved = await noteImage({ name: "Lunar phases.png", data });
    return (await noteImage(saved)).url;
  }, image);
  assert.equal(preview, "data:image/png;base64," + image);
  await page.getByRole("button", { name: "Collection media", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search media" }).fill("lunar");
  await page
    .getByRole("button", { name: /lunar phases.*png/i })
    .first()
    .click();
  await page.getByText("460 × 84 px", { exact: true }).waitFor();
  await page.getByText("1 note · 1 card", { exact: true }).waitFor();
  await verifyMediaFileActions(page, testRoot, media, selectImport);
  await verifyBackupRestore(page, profile, runtime, importedNotes);
  // Quit while an unpacked backup is waiting for the user's approval.
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await page.getByRole("dialog", { name: "Restore backup?" }).waitFor();
  assert.ok((await readdir(profile)).some((name) => name.startsWith(".orbit-restore-")));
  console.log(
    "Verified Electron file panels, frozen text and Mnemosyne imports, modern and legacy exports, and collection restoration.",
  );
} finally {
  await runtime.close();
}
assert.deepEqual(await readdir(staging), [], "discard reviewed import files after closing");
assert.ok(
  !(await readdir(profile)).some((name) => name.startsWith(".orbit-restore-")),
  "discard the unconfirmed backup after quitting",
);
