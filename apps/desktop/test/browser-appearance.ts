import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import { readTemplateLayout } from "@orbit/collection/note-type-editors";
import { editBrowserAppearance } from "./edit-browser-appearance.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, type Locator } from "playwright-core";
import { seedBrowserAppearance } from "../../../packages/collection/test/fixtures/browser-appearance.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-packaged-font-"));
try {
  const path = join(profile, "User 1", "collection.anki2");
  const { reverse, normal, cloze } = seedBrowserAppearance(path);
  const runtime = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await runtime.firstWindow();
    await using _coverage = await rendererCoverage(page);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const row = (id: number) => page.locator('[data-browser-row="' + id + '"]');
    const cell = (id: number, column: string) => row(id).locator('[data-column="' + column + '"]');
    async function show(columns: string[]) {
      await button("Columns").click();
      for (const name of columns)
        await page.getByRole("menuitemcheckbox", { name, exact: true }).click();
      await page.keyboard.press("Escape");
    }
    const textStyle = (el: Locator) =>
      el.evaluate((node) => {
        const s = getComputedStyle(node);
        return { family: s.fontFamily, size: s.fontSize, dir: s.direction, align: s.textAlign };
      });
    async function verifyFace(id: number, column: string, family: string, size: number) {
      const field = cell(id, column).locator("span[data-browser-font-size]");
      const style = await textStyle(field);
      assert.ok(style.family.replaceAll('"', "").startsWith(family + ","), style.family);
      assert.equal(style.size, size + "px");
      assert.ok((await row(id).evaluate((node) => node.clientHeight)) >= size);
    }
    await button("Card browser").click();
    await show(["Answer", "Sort field"]);
    for (const col of ["question", "answer", "noteFld"]) {
      await verifyFace(reverse.cards[0], col, "Times New Roman", 22);
      await verifyFace(reverse.cards[1], col, "Menlo", 18);
      await verifyFace(cloze.cards[1], col, "Georgia", 17);
    }
    assert.equal((await textStyle(cell(reverse.cards[0], "noteFld"))).dir, "rtl");
    assert.equal((await textStyle(cell(reverse.cards[0], "deck"))).dir, "ltr");
    assert.ok(
      (await textStyle(row(normal.cards[0]).locator(".browser-row-title"))).family.includes(
        "Inter",
      ),
    );
    assert.ok((await textStyle(cell(reverse.cards[0], "deck"))).family.includes("Inter"));
    const screenshots = process.env.ORBIT_SCREENSHOT_DIR;
    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await page.screenshot({ path: join(screenshots, "card-fonts.png"), animations: "disabled" });
    }
    await button("Notes").click();
    await show(["Question", "Answer"]);
    for (const col of ["question", "answer", "noteFld"])
      await verifyFace(reverse.noteId, col, "Times New Roman", 22);
    await page.setViewportSize({ width: 390, height: 700 });
    const sortTitle = row(reverse.noteId).locator(".browser-row-title");
    assert.equal((await textStyle(sortTitle)).dir, "rtl");
    assert.equal((await textStyle(sortTitle)).align, "start");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok((await textStyle(cell(reverse.noteId, "noteType"))).family.includes("Inter"));
    if (screenshots)
      await page.screenshot({
        path: join(screenshots, "note-fonts-390.png"),
        animations: "disabled",
      });
    await editBrowserAppearance(page, reverse.cards[0], screenshots);
  } finally {
    await runtime.close();
  }
  const reopened = await openAnkiCollection(path);
  try {
    const note = await reopened.getNote(reverse.noteId);
    const layout = await readTemplateLayout(path, note.noteTypeId);
    assert.deepEqual(layout.templates[0].browser, {
      front: "Catalog · {{Front}}",
      back: "Meaning · {{Back}}",
      font: "Georgia",
      size: 16,
    });
    assert.equal(layout.templates[1].browser?.font, "Menlo");
    const face = await reopened.renderCard(reverse.cards[0], "question");
    assert.match(face.html, /ABC · سماء/);
    assert.doesNotMatch(face.html, /Catalog ·/);
  } finally {
    await reopened.close();
  }
  console.log(
    "Packaged Cards and Notes honor template fonts, sizes and RTL sort fields at desktop and compact widths.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
