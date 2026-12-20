import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, type Page } from "playwright-core";
import {
  createProfileWithoutOcclusion,
  readOcclusionNotes,
} from "../../../packages/collection/test/fixtures/image-occlusion.ts";
import { root } from "@orbit/collection";
import { chooseOption } from "./choose-option.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-image-masks-"));
const path = join(profile, "User 1", "collection.anki2");
const picture = join(root, "apps/desktop/test/fixtures/lunar-phases.png");
const out = process.env.ORBIT_SCREENSHOT_DIR;
async function capture(page: Page, name: string) {
  if (!out) return;
  await mkdir(out, { recursive: true });
  await page.screenshot({ path: join(out, name + ".png"), animations: "disabled", scale: "css" });
}
try {
  createProfileWithoutOcclusion(path);
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    await page.setViewportSize({ width: 1080, height: 800 });
    const button = (n: string) => page.getByRole("button", { name: n, exact: true });
    await button("Note types").click();
    await button("New note type").click();
    const creator = page.getByRole("dialog", { name: "New note type" });
    const source = creator.getByRole("combobox", { name: "Start from" });
    const name = creator.getByLabel("Name", { exact: true });
    assert.equal(await name.inputValue(), "Basic 2");
    await page.setViewportSize({ width: 390, height: 730 });
    await source.click();
    const list = page.getByRole("listbox");
    await list.getByRole("option", { name: "Image Occlusion", exact: true }).waitFor();
    assert.equal(await list.getByRole("option", { name: "Basic", exact: true }).count(), 2);
    const bounds = await list.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
    await capture(page, "stock-source-390");
    await list
      .getByRole("group", { name: "From collection" })
      .getByRole("option", { name: "Basic", exact: true })
      .click();
    assert.equal(await name.inputValue(), "");
    await name.fill("My recall");
    await chooseOption(source, { label: "Image Occlusion" });
    assert.equal(await name.inputValue(), "My recall");
    await name.fill("Image Occlusion");
    await page.setViewportSize({ width: 1080, height: 800 });
    await capture(page, "new-stock-type");
    await creator.getByRole("button", { name: "Create note type" }).click();
    await creator.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: "Image Occlusion", exact: true }).waitFor();
    await button("Add note").click();
    const form = page.getByRole("dialog", { name: /^(Add note|Create copy|Edit note)$/ });
    assert.match(
      await form.getByRole("combobox", { name: "Note type", exact: true }).innerText(),
      /Image Occlusion/,
    );
    const attach = form.getByLabel("Image for masks");
    await attach.setInputFiles(picture);
    const canvas = form.getByRole("group", { name: "Image mask canvas" });
    await canvas.waitFor();
    assert.ok(await form.getByRole("button", { name: "Add note", exact: true }).isDisabled());
    await form
      .getByRole("textbox", { name: "Header", exact: true })
      .fill("Identify the masked lunar phase");
    async function draw(x: number, width: number) {
      await canvas.scrollIntoViewIfNeeded();
      const bounds = await canvas.boundingBox();
      assert.ok(bounds);
      await page.mouse.move(bounds.x + x * bounds.width, bounds.y + 0.22 * bounds.height);
      await page.mouse.down();
      await page.mouse.move(bounds.x + (x + width) * bounds.width, bounds.y + 0.8 * bounds.height, {
        steps: 5,
      });
      await page.mouse.up();
    }
    await draw(0.26, 0.11);
    await button("Draw ellipse").click();
    await draw(0.75, 0.12);
    const mask2 = canvas.getByRole("button", { name: "Card 2 ellipse mask" });
    await mask2.waitFor();
    await button("Undo mask change").click();
    await mask2.waitFor({ state: "hidden" });
    await button("Redo mask change").click();
    await mask2.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowLeft");
    await chooseOption(form.getByRole("combobox", { name: "Next mask" }), { label: "Card 1" });
    await draw(0.42, 0.1);
    await canvas.getByRole("button", { name: "Card 1 ellipse mask" }).waitFor();
    const rotatedMask = canvas.getByRole("button", { name: "Card 1 ellipse mask" });
    await rotatedMask.focus();
    const rotation = form.getByRole("spinbutton", { name: "Rotation" });
    await rotation.fill("18");
    await rotation.press("Enter");
    assert.match((await rotatedMask.getAttribute("transform")) ?? "", /^rotate\(18 /);
    await button("Undo mask change").click();
    assert.match((await rotatedMask.getAttribute("transform")) ?? "", /^rotate\(0 /);
    await button("Redo mask change").click();
    assert.match((await rotatedMask.getAttribute("transform")) ?? "", /^rotate\(18 /);
    await rotatedMask.focus();
    await capture(page, "mask-editor");
    await button("Draw polygon").click();
    await canvas.scrollIntoViewIfNeeded();
    const polygonBounds = await canvas.boundingBox();
    assert.ok(polygonBounds);
    for (const [x, y] of [
      [0.08, 0.2],
      [0.18, 0.2],
      [0.14, 0.5],
      [0.18, 0.8],
      [0.08, 0.8],
    ]) {
      await page.mouse.click(
        polygonBounds.x + x * polygonBounds.width,
        polygonBounds.y + y * polygonBounds.height,
      );
    }
    await canvas.press("Enter");
    const polygonMask = canvas.getByRole("button", { name: /^Cards? 1(?:, 2)? polygon mask$/ });
    await polygonMask.waitFor();
    await polygonMask.focus();
    await polygonMask.press("ArrowRight");
    await polygonMask.press("Shift+ArrowDown");
    await button("Undo mask change").click();
    await button("Redo mask change").click();
    await button("Select and move").click();
    await polygonMask.focus();
    await rotation.fill("18");
    await rotation.press("Enter");
    assert.match((await polygonMask.getAttribute("transform")) ?? "", /^rotate\(18 /);
    const corner = canvas.getByRole("button", { name: "Card 1 polygon corner 3" });
    const polygonShape = polygonMask.locator("polygon");
    const originalPoints = await polygonShape.getAttribute("points");
    const screenCorners = () =>
      canvas.locator("[data-vertex]").evaluateAll((nodes) =>
        nodes.map((node) => {
          const c = node as SVGCircleElement;
          const point = new DOMPoint(c.cx.baseVal.value, c.cy.baseVal.value).matrixTransform(
            c.getScreenCTM()!,
          );
          return { x: point.x, y: point.y };
        }),
      );
    const beforeCorners = await screenCorners();
    await corner.focus();
    await corner.press("ArrowRight");
    const afterCorners = await screenCorners();
    for (let i = 0; i < beforeCorners.length; i++) {
      assert.ok(
        Math.abs(
          afterCorners[i].x - beforeCorners[i].x - (i === 2 ? 0.002 * polygonBounds.width : 0),
        ) < 0.3,
      );
      assert.ok(Math.abs(afterCorners[i].y - beforeCorners[i].y) < 0.3);
    }
    assert.notEqual(await polygonShape.getAttribute("points"), originalPoints);
    await button("Undo mask change").click();
    assert.equal(await polygonShape.getAttribute("points"), originalPoints);
    await polygonMask.focus();
    const cornerBounds = await corner.boundingBox();
    assert.ok(cornerBounds);
    await page.mouse.move(
      cornerBounds.x + cornerBounds.width / 2,
      cornerBounds.y + cornerBounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      cornerBounds.x + cornerBounds.width / 2 + 8,
      cornerBounds.y + cornerBounds.height / 2,
      { steps: 4 },
    );
    await page.mouse.up();
    assert.notEqual(await polygonShape.getAttribute("points"), originalPoints);
    await canvas.getByRole("button", { name: "Add polygon corner after 1", exact: true }).click();
    assert.equal(await canvas.locator("[data-vertex]").count(), 6);
    await canvas
      .getByRole("button", { name: "Card 1 polygon corner 2", exact: true })
      .press("Delete");
    assert.equal(await canvas.locator("[data-vertex]").count(), 5);
    await button("Undo mask change").click();
    await polygonMask.focus();
    assert.equal(await canvas.locator("[data-vertex]").count(), 6);
    await button("Redo mask change").click();
    await polygonMask.focus();
    assert.equal(await canvas.locator("[data-vertex]").count(), 5);
    const editedPolygonPoints = await polygonShape.getAttribute("points");
    await capture(page, "polygon-editor");
    await form.getByLabel("Selected mask", { exact: true }).click();
    await page.getByRole("checkbox", { name: "Card 2", exact: true }).check();
    await capture(page, "mask-assignments");
    await page.getByRole("checkbox", { name: "Card 1", exact: true }).uncheck();
    await page.keyboard.press("Escape");
    await canvas.getByRole("button", { name: "Card 2 polygon mask", exact: true }).waitFor();
    await button("Undo mask change").click();
    await polygonMask.focus();
    await form.getByLabel("Selected mask", { exact: true }).click();
    await button("Make always-visible annotation").click();
    await canvas.getByRole("button", { name: "Annotation polygon mask", exact: true }).waitFor();
    await button("Undo mask change").click();
    await polygonMask.focus();
    await form.getByLabel("Selected mask", { exact: true }).click();
    await button("Move to new card").click();
    await canvas.getByRole("button", { name: "Card 3 polygon mask", exact: true }).waitFor();
    await button("Undo mask change").click();
    await polygonMask.focus();
    await polygonMask.press("ArrowRight");
    const sharedPolygonPoints = await polygonShape.getAttribute("points");
    assert.notEqual(sharedPolygonPoints, editedPolygonPoints);
    assert.equal(await polygonMask.getAttribute("aria-label"), "Cards 1, 2 polygon mask");
    await capture(page, "shared-polygon-editor");
    await button("Add text label").click();
    await button("Insert centered label").click();
    const label = form.getByRole("textbox", { name: "Label text", exact: true });
    const labelText = "Moon: A\\B\n<phase> & 日本語";
    await label.fill("Invalid }} marker");
    assert.equal(await label.getAttribute("aria-invalid"), "true");
    assert.equal(await label.evaluate((el) => (el as HTMLTextAreaElement).checkValidity()), false);
    await label.fill(labelText);
    assert.equal(await label.evaluate((el) => (el as HTMLTextAreaElement).checkValidity()), true);
    const labelSize = form.getByRole("spinbutton", { name: "Text size" });
    await labelSize.fill("12");
    await labelSize.press("Enter");
    await canvas.getByRole("button", { name: "Text annotation" }).focus();
    await page.keyboard.press("ArrowDown");
    await capture(page, "text-editor");
    await page.setViewportSize({ width: 390, height: 730 });
    assert.ok(await form.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await capture(page, "mask-editor-390");
    await page.setViewportSize({ width: 1080, height: 800 });
    await form.getByRole("button", { name: "Add note", exact: true }).click();
    await form.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1360, height: 800 });
    await button("Card browser").click();
    const rows = page.locator("tr[data-browser-row]");
    await rows.nth(1).waitFor();
    assert.equal(await rows.count(), 2);
    await rows.first().locator('[data-column="question"] button').click();
    await button("Edit note").click();
    await mask2.waitFor();
    assert.match((await rotatedMask.getAttribute("transform")) ?? "", /^rotate\(18/);
    await polygonMask.waitFor();
    assert.equal(await polygonShape.getAttribute("points"), sharedPolygonPoints);
    assert.match((await polygonMask.getAttribute("transform")) ?? "", /^rotate\(18 /);
    await canvas.getByRole("button", { name: "Text annotation" }).focus();
    assert.equal(await label.inputValue(), labelText);
    await form
      .getByRole("textbox", { name: "Header", exact: true })
      .fill("Identify this lunar phase");
    await form.getByRole("button", { name: "Save changes" }).click();
    await form.waitFor({ state: "hidden" });
    await button("Create copy of note").click();
    await mask2.waitFor();
    await form
      .getByRole("textbox", { name: "Header", exact: true })
      .fill("Which phases are covered?");
    await form.getByRole("button", { name: "Add copy" }).click();
    await form.waitFor({ state: "hidden" });
    await rows.nth(3).waitFor();
    await button("Deck library").click();
    await button("Default").click();
    const [review] = await Promise.all([waitForReviewer(app), button("Study deck").click()]);
    const frame = review.frameLocator('iframe[title="Study card"]');
    const painted = frame.locator("#image-occlusion-canvas");
    await painted.waitFor();
    assert.equal(await frame.locator('[data-shape="text"]').getAttribute("data-text"), labelText);
    const drawing = await painted.evaluate(async (el) => {
      const canvas = el as HTMLCanvasElement;
      for (let i = 0; i < 60; i++) {
        const ctx = canvas.getContext("2d");
        if (
          ctx &&
          canvas.width &&
          canvas.height &&
          Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data).some(
            (n, i) => i % 4 === 3 && n > 0,
          )
        )
          return true;
        await new Promise(requestAnimationFrame);
      }
      return false;
    });
    assert.ok(drawing, "The reviewer must paint actual masks over the image.");
    await capture(review, "mask-question");
    await review.getByRole("button", { name: "Show answer", exact: true }).click();
    await frame.locator("#toggle").waitFor();
    await frame.locator("#toggle").click();
  } finally {
    await app.close();
  }
  const notes = readOcclusionNotes(path);
  assert.equal(notes.length, 2);
  const bytes = (await readFile(picture)).toString("base64");
  for (const [i, note] of notes.entries()) {
    assert.equal(note.header, i ? "Which phases are covered?" : "Identify this lunar phase");
    assert.equal(note.imageData, bytes);
    assert.deepEqual(note.occlusions.map((g) => [g.ordinal, g.shapes.length]).sort(), [
      [0, 1],
      [1, 3],
      [2, 2],
    ]);
    assert.equal(note.cardCount, 2);
    const polygons = note.occlusions
      .flatMap((group) => group.shapes)
      .filter((shape) => shape.shape === "polygon");
    assert.equal(polygons.length, 2);
    for (const polygon of polygons)
      assert.equal(polygon.properties.find((property) => property.name === "angle")?.value, "500");
  }
  console.log(
    "Packaged stock type restoration and image occlusion passed for drawing, keyboard edits, grouping, history, copy, narrow layout, review and native note readback.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
