import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { root } from "@orbit/collection";

const profile = await mkdtemp(join(tmpdir(), "orbit-infinite-"));
try {
  await mkdir(join(profile, "User 1"));
  {
    using core = openCollection(join(profile, "User 1", "collection.anki2"), { create: true });
    const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    for (let index = 0; index < 400; index++) {
      const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = ["Specimen " + String(index).padStart(3, "0"), "Field observation"];
      core.invoke("AddNote", { note, deckId: 1 });
    }
  }
  const app = await _electron.launch({
    executablePath: join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    await (await app.browserWindow(page)).evaluate((win) => win.setContentSize(1360, 900));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Card browser").click();
    for (const mode of ["Cards", "Notes"] as const) {
      await button(mode).click();
      const table = page.getByRole(mode === "Cards" ? "grid" : "table", { name: mode });
      await table.locator("[data-browser-row]").first().waitFor();
      if (await button("First result").isEnabled()) await button("First result").click();
      await page.getByText("Result 1 of 400", { exact: true }).waitFor();
      assert.equal(await button("Next page").count(), 0);
      const first = await table
        .locator("[data-browser-row]")
        .first()
        .getAttribute("data-browser-row");
      await table.locator("[data-browser-row]").first().getByRole("checkbox").check();
      const scroll = table.locator("..");
      for (let count = 100; count <= 300; count += 50) {
        await scroll.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await page.waitForFunction(
          (count) =>
            Number(
              document.querySelector("[data-loaded-rows]")?.getAttribute("data-loaded-rows"),
            ) >= count,
          count,
        );
      }
      assert.ok(
        (await table.locator("[data-browser-row]").count()) < 65,
        "DOM rows stay bounded as loaded data grows",
      );
      if (process.env.ORBIT_SCREENSHOT_DIR) {
        await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
        await page.screenshot({
          path: join(process.env.ORBIT_SCREENSHOT_DIR, `browser-${mode.toLowerCase()}.png`),
        });
      }
      await scroll.evaluate((el) => {
        el.scrollTop = 0;
      });
      const original = table.locator('[data-browser-row="' + first + '"]');
      await original.waitFor();
      assert.equal(await original.getByRole("checkbox").isChecked(), true);
      await button("Clear selection").click();
      await button("Last result").click();
      await page.getByText("Result 400 of 400", { exact: true }).waitFor();
      await table.locator("[data-inspected=true]").waitFor();
      await scroll.evaluate((el) => {
        el.scrollTop = 0;
      });
      await page.waitForFunction(
        () =>
          Number(document.querySelector("[data-loaded-rows]")?.getAttribute("data-loaded-rows")) >=
          100,
      );
      await button("First result").click();
      await page.getByText("Result 1 of 400", { exact: true }).waitFor();
      await table.locator("[data-inspected=true]").waitFor();
      if (mode === "Cards") {
        await table.locator('[data-index="0"]').getByRole("button").first().focus();
        for (let index = 1; index <= 65; index++) {
          await page.keyboard.press("ArrowDown");
          await page
            .waitForFunction(
              (index) =>
                Number(
                  document.activeElement?.closest("[data-index]")?.getAttribute("data-index"),
                ) === index,
              index,
            )
            .catch(async (error) => {
              console.log(
                "Keyboard index",
                index,
                await page.evaluate(() => ({
                  active: document.activeElement?.outerHTML,
                  row: document.activeElement?.closest("[data-index]")?.getAttribute("data-index"),
                  loaded: document
                    .querySelector("[data-loaded-rows]")
                    ?.getAttribute("data-loaded-rows"),
                })),
              );
              throw error;
            });
        }
      }
    }
    console.log(
      "Cards and Notes load 300 of 400 rows by scrolling with bounded DOM and retained selection.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
