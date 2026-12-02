import assert from "node:assert/strict";
import type { Locator, Page } from "playwright-core";

const width = (cell: Locator) =>
  cell.evaluate((el) => Math.round(el.getBoundingClientRect().width));
const order = (table: Locator) =>
  table
    .locator("thead th[data-column]")
    .evaluateAll((cells) => cells.map((el) => el.getAttribute("data-column")));

export async function verifyColumnLayout(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const table = page.getByRole("grid", { name: "Cards" });
  const notes = page.getByRole("table", { name: "Notes" });
  const heading = (grid: Locator, key: string) =>
    grid.locator('thead th[data-column="' + key + '"]');
  const deck = heading(table, "deck");
  const due = heading(table, "due");
  const check = table.locator("tbody tr").first().getByRole("checkbox");
  await table.waitFor();
  const original = await order(table);
  const start = await width(deck);
  const originalRight = await deck.evaluate((el) => el.getBoundingClientRect().right);
  await check.check();

  const handle = table.getByRole("separator", { name: "Resize Deck" });
  await handle.scrollIntoViewIfNeeded();
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 53, y, { steps: 5 });
  await page.mouse.up();
  assert.ok(Math.abs((await width(deck)) - start - 53) < 2, "Deck tracks a 53px pointer drag");
  const newRight = await deck.evaluate((el) => el.getBoundingClientRect().right);
  assert.ok(Math.abs(newRight - originalRight - 53) < 2, "Dragged boundary follows the pointer");
  await handle.press("ArrowRight");
  const resized = await width(deck);
  assert.ok(Math.abs(resized - start - 61) < 2);
  // Initiate an actual browser drag, landing on the left half of Due.
  await deck.dragTo(due, { targetPosition: { x: 12, y: 10 } });
  const moved = await order(table);
  assert.equal(moved.indexOf("deck") + 1, moved.indexOf("due"));
  assert.equal(moved[0], "question");
  assert.equal(await table.locator("th[aria-sort]").count(), 0);
  assert.ok(await check.isChecked());

  await button("Notes").click();
  await notes.waitFor();
  const title = heading(notes, "noteFld");
  await title.getByRole("separator").press("Shift+F10");
  await page.getByRole("menuitem", { name: "Move right", exact: true }).click();
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Resize Sort field",
  );
  assert.deepEqual((await order(notes)).slice(0, 2), ["noteType", "noteFld"]);
  assert.deepEqual(
    await notes
      .locator("tbody tr")
      .first()
      .locator("[data-column]")
      .evaluateAll((cells) => cells.map((el) => el.getAttribute("data-column"))),
    await order(notes),
  );
  const count = heading(notes, "template");
  const countWidth = await width(count);
  await count.getByRole("separator").press("Shift+ArrowRight");
  assert.ok(Math.abs((await width(count)) - countWidth - 32) < 2);

  await page.reload();
  await button("Card browser").click();
  await table.waitFor();
  assert.deepEqual(await order(table), moved);
  assert.equal(await width(deck), resized);
  await button("Columns").click();
  const toggle = page.getByRole("menuitemcheckbox", { name: "Deck", exact: true });
  await toggle.click();
  await toggle.click();
  await page.keyboard.press("Escape");
  assert.deepEqual(await order(table), moved);
  assert.equal(await width(deck), resized);
  await button("Columns").click();
  await page.getByRole("menuitem", { name: "Reset widths and order" }).click();
  assert.deepEqual(await order(table), original);
  assert.equal(await width(deck), start);

  const question = heading(table, "question");
  await question.getByRole("separator").press("Shift+ArrowRight");
  const savedQuestionWidth = await width(question);
  const oldViewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 390, height: 680 });
  assert.ok((await width(question)) < 300, "Pinned question leaves adjacent columns reachable");
  const left = await question.evaluate((el) => el.getBoundingClientRect().left);
  await table.locator("..").evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  assert.ok(
    Math.abs((await question.evaluate((el) => el.getBoundingClientRect().left)) - left) < 2,
  );
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize(oldViewport);
  assert.ok(Math.abs((await width(question)) - savedQuestionWidth) < 2);
  await table.locator("..").evaluate((el) => {
    el.scrollLeft = 0;
  });
  await button("Columns").click();
  await page.getByRole("menuitem", { name: "Reset widths and order" }).click();

  await button("Notes").click();
  await notes.waitFor();
  assert.deepEqual((await order(notes)).slice(0, 2), ["noteType", "noteFld"]);
  assert.ok(Math.abs((await width(count)) - countWidth - 32) < 2);
  await count.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reset width", exact: true }).click();
  assert.equal(await width(count), countWidth);
  await button("Cards").click();
  await table.waitFor();
}
