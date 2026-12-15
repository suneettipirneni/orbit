import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { root } from "@orbit/collection";

const profile = await mkdtemp(join(tmpdir(), "orbit-row-drag-"));
try {
  await mkdir(join(profile, "User 1"));
  {
    using core = openCollection(join(profile, "User 1", "collection.anki2"), { create: true });
    const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    for (let i = 0; i < 64; i++) {
      const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = [`Observation ${String(i).padStart(2, "0")}`, "Recorded in the field"];
      core.invoke("AddNote", { deckId: 1, note });
    }
  }
  const dev = process.argv.includes("--dev");
  const app = await _electron.launch({
    executablePath: dev
      ? undefined
      : join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    args: dev ? [join(root, "apps/desktop")] : [],
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    const win = await app.browserWindow(page);
    await win.evaluate((w) => w.setContentSize(1360, 900));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Card browser").click();
    for (const mode of ["Cards", "Notes"] as const) {
      await button(mode).click();
      const grid = page.getByRole(mode === "Cards" ? "grid" : "table", { name: mode });
      const rows = grid.locator("tbody [data-browser-row]");
      await rows.nth(10).waitFor();
      const check = (i: number) => grid.locator('[data-index="' + i + '"]').getByRole("checkbox");
      const selected = () =>
        rows.evaluateAll((nodes) =>
          nodes.flatMap((el) =>
            el.querySelector('[role="checkbox"]')?.getAttribute("aria-checked") === "true"
              ? [Number(el.getAttribute("data-index"))]
              : [],
          ),
        );
      async function allSelected() {
        const container = grid.locator("..");
        const top = await container.evaluate((el) => el.scrollTop);
        const values = new Set<number>();
        for (let offset = 0; ;) {
          const geometry = await container.evaluate((el, offset) => {
            el.scrollTop = offset;
            return { height: el.clientHeight, total: el.scrollHeight };
          }, offset);
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
          );
          for (const value of await selected()) values.add(value);
          if (offset + geometry.height >= geometry.total) break;
          offset += geometry.height / 2;
        }
        await container.evaluate((el, top) => {
          el.scrollTop = top;
        }, top);
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        return [...values].sort((a, b) => a - b);
      }
      async function point(i: number) {
        const box = await check(i).boundingBox();
        assert.ok(box);
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }
      async function drag(start: number, ...ends: number[]) {
        const a = await point(start);
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        for (const end of ends) {
          const b = await point(end);
          await page.mouse.move(b.x, b.y, { steps: 5 });
        }
        await page.mouse.up();
      }
      const title = (i: number) => grid.locator(`[data-index="${i}"] th[scope=row] button`);
      async function dragTitle(start: number, end: number) {
        const box = await title(start).boundingBox();
        assert.ok(box);
        const x = box.x + box.width / 2;
        await page.mouse.move(x, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(x, (await point(end)).y, { steps: 10 });
        await page.mouse.up();
      }
      await dragTitle(2, 5);
      assert.deepEqual(await selected(), [2, 3, 4, 5], mode + " vertical drag selects whole rows");
      assert.equal(await grid.locator('[data-range="true"]').count(), 0);
      await dragTitle(5, 4);
      assert.deepEqual(await selected(), [2, 3], "a reverse drag clears only the swept rows");
      const modifier = process.platform === "darwin" ? "Meta" : "Control";
      if (mode === "Cards") {
        await page.keyboard.press(modifier + "+4");
        await grid.getByRole("img", { name: "Blue flag" }).nth(1).waitFor();
        assert.deepEqual(await selected(), [2, 3]);
        assert.equal(await grid.getByRole("img", { name: "Blue flag" }).count(), 2);
        await page.keyboard.press(modifier + "+4");
        await grid.getByRole("img", { name: "Blue flag" }).first().waitFor({ state: "hidden" });
      }
      await button("Clear selection").click();
      await check(9).click();
      assert.deepEqual(await selected(), [9]);
      await drag(1, 5, 3);
      assert.deepEqual(await selected(), [1, 2, 3, 9], "contracting a drag restores outside rows");
      await drag(3, 1);
      assert.deepEqual(await selected(), [9], "dragging from a checked row clears the range");
      await check(2).click();
      await check(5).click({ modifiers: ["Shift"] });
      assert.deepEqual(
        await selected(),
        [2, 3, 4, 5, 9],
        "Shift-click keeps its independent anchor",
      );
      await button("Clear selection").click();
      await drag(2, 6);
      assert.deepEqual(await selected(), [2, 3, 4, 5, 6]);
      await check(8).click({ modifiers: ["Shift"] });
      assert.deepEqual(
        await selected(),
        [2, 3, 4, 5, 6, 7, 8],
        "Shift-click extends from the drag start",
      );
      await check(4).click({ button: "right" });
      await page.getByRole("menu").waitFor();
      await page
        .getByRole("menuitem", { name: "Move to deck…", exact: true })
        .locator('[data-slot="context-menu-shortcut"]')
        .waitFor();
      await page.keyboard.press("Escape");
      assert.deepEqual(
        await selected(),
        [2, 3, 4, 5, 6, 7, 8],
        "context menu retains dragged rows",
      );
      const out = process.env.ORBIT_SCREENSHOT_DIR;
      if (out) {
        await mkdir(out, { recursive: true });
        await page.screenshot({
          path: join(out, mode.toLowerCase() + "-drag.png"),
          animations: "disabled",
          scale: "css",
        });
      }
      await button("Clear selection").click();
      if (mode === "Cards") {
        const from = await rows.nth(1).locator("[data-grid-cell]").first().boundingBox();
        const to = await rows.nth(3).locator("[data-grid-cell]").nth(1).boundingBox();
        assert.ok(from && to);
        await page.mouse.move(from.x + 12, from.y + 12);
        await page.mouse.down();
        await page.mouse.move(to.x + 12, to.y + 12, { steps: 8 });
        await page.mouse.up();
        assert.deepEqual(await selected(), [], "cell selection does not check rows");
        assert.equal(await grid.locator('[data-range="true"]').count(), 6);
      }
      const scroll = grid.locator("..");
      await scroll.evaluate((el) => {
        el.scrollTop = 0;
      });
      await check(0).click();
      async function dragToBottom() {
        const start = await point(1);
        const bounds = await scroll.boundingBox();
        assert.ok(bounds);
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x, bounds.y + bounds.height - 14, { steps: 6 });
        await page.waitForFunction(
          () => (document.querySelector(".browser-table")?.parentElement?.scrollTop ?? 0) > 500,
        );
        await page.mouse.move(start.x, bounds.y + bounds.height / 2);
      }
      await dragToBottom();
      assert.ok(
        Number((await page.locator(".batch-count strong").innerText()).match(/\d+/)?.[0]) > 15,
        "edge scrolling extends selection past initial viewport",
      );
      await page.keyboard.press("Escape");
      await page.mouse.up();
      assert.deepEqual(await allSelected(), [0], "Escape restores pre-drag checked rows");
      const stopped = await scroll.evaluate((el) => el.scrollTop);
      await page.waitForTimeout(100);
      assert.equal(await scroll.evaluate((el) => el.scrollTop), stopped, "cancel stops animation");
      await scroll.evaluate((el) => {
        el.scrollTop = 0;
      });
      await dragToBottom();
      await page.mouse.up();
      const committed = await allSelected();
      assert.ok(committed.length > 15);
      assert.deepEqual(
        committed,
        Array.from({ length: committed.length }, (_, i) => i),
        "auto-scroll keeps the inclusive range",
      );
      const bounds = await scroll.boundingBox();
      assert.ok(bounds);
      const header = await grid
        .locator("thead th")
        .first()
        .evaluate((el) => el.getBoundingClientRect().bottom);
      const firstVisible = await rows.evaluateAll(
        (nodes, top) =>
          Number(
            nodes.find((el) => el.getBoundingClientRect().top > top)?.getAttribute("data-index"),
          ),
        header + 2,
      );
      assert.ok(firstVisible > 0 && committed.includes(firstVisible));
      const from = await point(firstVisible);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x, header + 4, { steps: 6 });
      await page.waitForFunction(
        () => document.querySelector(".browser-table")?.parentElement?.scrollTop === 0,
      );
      await page.mouse.up();
      assert.deepEqual(
        await allSelected(),
        committed.filter((i) => i > firstVisible),
        "top edge clears the inclusive range while scrolling upward",
      );
      const released = await scroll.evaluate((el) => el.scrollTop);
      await page.waitForTimeout(100);
      assert.equal(
        await scroll.evaluate((el) => el.scrollTop),
        released,
        "release stops animation",
      );
      await button("Clear selection").click();
    }
  } finally {
    await app.close();
  }
  console.log(
    "Cards and Notes gutter drag selects, contracts, deselects, retains outside rows and preserves Shift-click and context menus; edge scrolling, Escape cancellation and release cleanup passed.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
