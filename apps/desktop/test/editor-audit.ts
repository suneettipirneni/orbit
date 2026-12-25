import { rendererCoverage } from "./renderer-coverage.ts";
import { readEditableNote } from "@orbit/collection/editable-note";
import { verifySourceDialog } from "./source-code-audit.ts";
import { verifyFontFamilyField } from "./font-family-field.ts";
import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkType } from "./type-audit.ts";
import { verifyRepeatEntry } from "./repeat-entry-audit.ts";
import { verifyManualCloze } from "./manual-cloze.ts";
import { verifyClozeSuggestion } from "./cloze-suggestion.ts";
import { verifyDuplicateEditor } from "./duplicate-audit.ts";
import { verifyTagPanel } from "./tag-audit.ts";
import { verifyMedia } from "./media-audit.ts";
import { verifyBatch } from "./batch-audit.ts";
import { chromium } from "playwright-core";
import { listen } from "@orbit/api";
import { startWorkspaceEngine } from "@orbit/collection";
import { root } from "@orbit/collection/test-engine";

const directory = await mkdtemp(join(tmpdir(), "orbit-authoring-"));
const path = join(directory, "collection.anki2");
const engine = startWorkspaceEngine({ databasePath: path, profile: "Web workspace", create: true });
try {
  const server = await listen(engine.call, false);
  try {
    const browser = await chromium.launch({
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1240, height: 800 } });
      await using _coverage = await rendererCoverage(page);
      page.setDefaultTimeout(12000);
      await page.context().grantPermissions(["microphone"], { origin: new URL(server.url).origin });
      await page.goto(server.url);
      await page.getByRole("button", { name: "Add note", exact: true }).waitFor();
      await verifyFontFamilyField(page);
      const font = await page.evaluate(async () => {
        await document.fonts.ready;
        const inter = await document.fonts.load('500 13px "Inter Variable"');
        return {
          stack: getComputedStyle(document.body).fontFamily,
          bundled: inter.some((face) => face.status === "loaded"),
        };
      });
      // Chromium may serialize BlinkMacSystemFont as "system-ui".
      assert.equal(font.stack.split(",")[0], '"Inter Variable"');
      assert.match(font.stack, /, -apple-system, .*system-ui, sans-serif$/);
      assert.ok(font.bundled, "The bundled Inter font must load offline");
      await page.getByRole("button", { name: "Activity", exact: true }).click();
      await page.getByRole("figure", { name: "Answers by day" }).waitFor();
      await page.getByRole("button", { name: "Forecast", exact: true }).click();
      await page.screenshot({ path: join(directory, "empty-library.png") });
      await page.getByRole("button", { name: "New deck", exact: true }).click();
      await page.getByLabel("Deck name").fill("Astronomy");
      await page.getByRole("button", { name: "Create deck", exact: true }).click();
      await page.getByRole("button", { name: "Astronomy", exact: true }).waitFor();
      await verifySourceDialog(page, directory);
      await page.getByRole("button", { name: "Add note", exact: true }).click();
      const dialog = page.locator("[data-slot=dialog-content].note-editor");
      const noteType = dialog.getByRole("combobox", { name: "Note type" });
      await chooseOption(noteType, { label: "Basic" });
      const front = dialog.getByRole("textbox", { name: "Front", exact: true });
      const back = dialog.getByRole("textbox", { name: "Back", exact: true });
      assert.equal(await front.evaluate((el) => getComputedStyle(el).fontSize), "15px");
      // Keep the tall editor while reserving the redesigned dialog’s 20px outer margin.
      const editorBounds = await dialog.boundingBox();
      assert.ok(editorBounds && editorBounds.height >= 740 && editorBounds.height <= 780);
      // A short Basic note should still open with room to write on both sides.
      for (const field of [front, back]) {
        const bounds = await field.boundingBox();
        assert.ok(bounds && bounds.height >= 120, "The desktop field has room for several lines");
      }
      await front.fill("What causes the phases of the Moon?");
      await back.fill("As the Moon orbits Earth, we see different portions of its sunlit half.");
      await page
        .frameLocator('iframe[title="Draft card content"]')
        .getByText("What causes the phases of the Moon?", { exact: true })
        .waitFor();
      await page.screenshot({ path: join(directory, "note-writing.png") });
      await chooseOption(noteType, { label: "Cloze" });
      await chooseOption(noteType, { label: "Basic" });
      assert.equal(await front.innerText(), "What causes the phases of the Moon?");
      await dialog.getByRole("button", { name: "Fields & templates" }).click();
      await dialog
        .getByRole("region", { name: "Fields and templates" })
        .getByText("Card 1", { exact: true })
        .click();
      await dialog.getByText("{{Front}}", { exact: true }).waitFor();
      await dialog.screenshot({ path: join(directory, "note-templates.png") });
      await dialog.getByRole("button", { name: "Fields & templates" }).click();
      await back.focus();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      const chooser = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name: "Attach image" }).click();
      await (await chooser).setFiles(join(root, "apps/desktop/test/fixtures/lunar-phases.png"));
      await back.locator("img").waitFor();
      await dialog.getByRole("textbox", { name: "Tags" }).fill("astronomy lunar-phases");
      await page.keyboard.press("Enter");
      await dialog.getByRole("button", { name: "Expand Back" }).click();
      assert.ok(await front.isHidden());
      assert.ok(await back.locator("img").isVisible());
      await dialog.screenshot({ path: join(directory, "expanded-field.png") });
      await back.focus();
      await page.keyboard.press("Escape");
      await front.waitFor({ state: "visible" });
      await back.focus();
      await dialog.getByRole("button", { name: "Preview back", exact: true }).click();
      await page
        .frameLocator('iframe[title="Draft card content"]')
        .getByText(/we see different portions/)
        .waitFor();
      assert.equal(
        await dialog
          .getByRole("heading", { name: "Add note", exact: true })
          .getAttribute("data-slot"),
        "dialog-title",
      );
      await checkType(page, [[".draft-preview h3", 13, 20, 550]]);
      await dialog.screenshot({ path: join(directory, "add-note.png") });
      await verifyMedia(page, dialog, back, directory).catch(async (error) => {
        throw new Error("Media editor state: " + (await dialog.innerText()), { cause: error });
      });
      await dialog.getByRole("button", { name: "Add note", exact: true }).click();
      await dialog.waitFor({ state: "detached" });
      const matches = await engine.call("cardGridSource", {
        query: "deck:Astronomy tag:lunar-phases",
        scope: "all",
        page: 0,
      });
      assert.equal(matches.total, 1);
      const saved = await readEditableNote(path, { cardId: matches.rows[0].id });
      assert.match(saved.fields[1].html, /src="lunar-phases.png"/);
      assert.doesNotMatch(
        saved.fields[1].html,
        /data:image|data-anki-source|sound-chip|data-sound|blob:/,
      );
      assert.match(saved.fields[1].html, /\[sound:Lunar phases\.webm\]/i);
      assert.match(saved.fields[1].html, /\[sound:Recording-.*?\]/i);
      await page.getByRole("button", { name: "Card browser", exact: true }).click();
      await page.setViewportSize({ width: 390, height: 640 });
      await page.getByRole("button", { name: "Sort by due" }).click();
      await page.locator('th[aria-sort="ascending"]').waitFor();
      await page.getByRole("button", { name: "Notes", exact: true }).click();
      // Wait for the converted selection and results before interacting with either view.
      const question = "What causes the phases of the Moon?";
      await page.getByText("1 matching note", { exact: true }).waitFor();
      const notes = page.getByRole("table", { name: "Notes" });
      await notes.getByRole("checkbox", { name: "Select " + question, disabled: false }).waitFor();
      await notes.getByRole("button", { name: question }).click();
      const drawer = page.getByRole("dialog");
      await drawer
        .getByText("Card 1", { exact: true })
        .waitFor()
        .catch(async (error) => {
          throw new Error(
            "Compact note inspector state: " + (await page.locator("body").innerText()),
            {
              cause: error,
            },
          );
        });
      const preview = page.frameLocator('iframe[title="Card preview"]');
      const prompt = preview.getByText(question, { exact: true });
      await prompt.waitFor();
      const withinViewport = await drawer.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return (
          rect.width <= innerWidth &&
          rect.bottom <= innerHeight + 1 &&
          document.documentElement.scrollWidth <= innerWidth
        );
      });
      assert.ok(withinViewport);
      await drawer.getByRole("button", { name: "Close details" }).click();
      await page.waitForFunction(() => document.activeElement?.id.startsWith("note-"));
      await page.getByRole("button", { name: "Cards", exact: true }).click();
      await page.getByText("1 matching card", { exact: true }).waitFor();
      const cards = page.getByRole("grid", { name: "Cards" });
      await cards.getByRole("checkbox", { name: "Select " + question, disabled: false }).waitFor();
      await cards.getByRole("button", { name: question }).click();
      await prompt.waitFor();
      const showBack = async () => {
        await page.locator(".inline-card-preview").getByRole("button", { name: "Back" }).click();
        const image = preview.locator('#qa img[src*="lunar"]');
        await image.waitFor();
        assert.ok(await image.evaluate((node: HTMLImageElement) => node.naturalWidth > 0));
        await preview.locator(".replay-button").first().waitFor();
        assert.doesNotMatch(await preview.locator("#qa").innerText(), /anki:play:/);
      };
      await showBack();
      await drawer.getByRole("button", { name: "Card info", exact: true }).click();
      await page.getByText("This card has no review history.").waitFor();
      await prompt.waitFor();
      await showBack();
      await page.locator("[data-card-text]").getByRole("button", { name: "Text" }).click();
      await page.locator(".side-image").waitFor();
      assert.doesNotMatch(await page.locator("[data-card-text]").innerText(), /anki:play:/);
      await page.getByText("2 attachments", { exact: true }).click();
      await page
        .locator(".side-media")
        .getByRole("button", { name: /^Lunar phases.webm$/i })
        .click();
      await page.waitForFunction(
        () => (document.querySelector<HTMLVideoElement>(".side-media video")?.videoWidth ?? 0) > 0,
      );
      await page.getByText("2 attachments", { exact: true }).click();
      assert.equal(await page.getByRole("group", { name: "Review period" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "Next card" }).isDisabled(), true);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.getByText("Note details", { exact: true }).click();
      await page.getByText("Scheduling preset", { exact: true }).waitFor();
      await page.getByText("Note details", { exact: true }).click();
      await page.screenshot({ path: join(directory, "card-info-compact.png"), fullPage: true });
      await page.getByRole("link", { name: "Back to card browser" }).click();
      await drawer.getByRole("button", { name: "Edit note" }).click();
      await dialog.locator("img[src^='data:image']").waitFor();
      await back.getByRole("button", { name: /^Preview Lunar phases\.webm$/i }).click();
      await page.waitForFunction(
        () =>
          (document.querySelector<HTMLVideoElement>(".attachment-player video")?.videoWidth ?? 0) >
          0,
      );
      await dialog.locator("video").scrollIntoViewIfNeeded();
      await dialog.screenshot({ path: join(directory, "editor-video-compact.png") });
      await dialog.getByRole("button", { name: "Close media preview" }).click();
      await dialog.screenshot({ path: join(directory, "editor-compact.png") });
      const box = await dialog.boundingBox();
      assert.ok(box && box.width <= 390 && box.height <= 640);
      await front.focus();
      await page.keyboard.press("End");
      await dialog.getByRole("button", { name: "Insert link", exact: true }).click();
      await dialog.getByLabel("Link", { exact: true }).fill("https://science.nasa.gov/moon/");
      await dialog.locator(".link-entry").getByRole("button", { name: "Insert link" }).click();
      await front.locator("a[href='https://science.nasa.gov/moon/']").waitFor();
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await dialog.getByRole("button", { name: "Discard changes" }).click();
      assert.deepEqual(
        (await readEditableNote(path, { cardId: matches.rows[0].id })).fields,
        saved.fields,
      );
      await verifyBatch(page, engine, directory);
      await verifyTagPanel(page, engine, directory);
      await verifyDuplicateEditor(page, engine);
      await verifyRepeatEntry(page, engine);
      await verifyManualCloze(page, engine, path);
      await verifyClozeSuggestion(page, directory, true);
      const clozes = await engine.call("cardGridSource", {
        query: "note:Cloze capital France atlas",
        scope: "all",
        page: 0,
      });
      assert.equal(clozes.total, 2, "Anki generated a second card from the suggested deletion");
      console.log("Verified editor and batch interactions. Screenshots:", directory);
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
