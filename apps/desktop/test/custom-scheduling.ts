import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { root } from "@orbit/collection";
import { openCollection } from "../../../packages/anki-core/src/index.ts";

const fsrs = process.argv.includes("--fsrs");
let interval = 12;
const directory = await mkdtemp(join(tmpdir(), "orbit-custom-packaged-"));
const path = join(directory, "User 1", "collection.anki2");
try {
  const core = openCollection(path, { create: true });
  try {
    const note = core.invoke<{ fields: string[] }>(
      "NewNote",
      core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }),
    );
    note.fields = ["Custom interval question", "Custom interval answer"];
    core.invoke("AddNote", { deckId: 1, note });
  } finally {
    core.close();
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Preferences", exact: true })
      .getByRole("button", { name: "Collection", exact: true })
      .click();
    await page.getByRole("button", { name: "Edit rules", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Custom scheduling", exact: true });
    const editor = dialog.getByRole("textbox", {
      name: "Custom scheduling JavaScript",
      exact: true,
    });
    const save = dialog.getByRole("button", { name: "Save changes", exact: true });
    await editor.fill("const = invalid");
    await save.click();
    await dialog.getByRole("alert").waitFor();
    const simpleScript =
      "await Promise.resolve();\nif (!document.getElementById('qa').textContent.includes('Custom interval question')) throw Error('Missing card DOM');\nconst status = document.createElement('span'); status.id = 'custom-scheduling-status'; status.textContent = 'Browser scheduling active'; document.body.appendChild(status);\nif (typeof ctx.seed !== 'bigint') throw Error('Expected BigInt seed');\nstates.easy.normal.review.scheduledDays = 12;\ncustomData.easy = { interval: 12, deck: ctx.deckName };";
    const script = fsrs
      ? (
          await readFile(
            join(root, "packages/anki-renderer/test/fixtures/fsrs4anki/scheduler.txt"),
            "utf8",
          )
        )
          .trimEnd()
          .replace("const display_memory_state = false;", "const display_memory_state = true;")
      : simpleScript;
    await editor.fill(script);
    await save.click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Edit rules", exact: true }).click();
    assert.equal(
      await editor.evaluate((element) =>
        Array.from(element.children, (line) => line.textContent).join("\n"),
      ),
      script,
    );
    await editor.fill("states.easy.normal.review.scheduledDays = 99;");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Edit rules", exact: true }).click();
    assert.equal(
      await editor.evaluate((element) =>
        Array.from(element.children, (line) => line.textContent).join("\n"),
      ),
      script,
      "Cancel must discard the draft",
    );
    if (process.env.ORBIT_SCREENSHOT_DIR) {
      await page.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "custom-scheduling.png"),
        animations: "disabled",
      });
    }
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("button", { name: "Deck library", exact: true }).click();
    await page.getByRole("button", { name: "Default", exact: true }).click();
    const [review] = await Promise.all([
      waitForReviewer(app),
      page.getByRole("button", { name: "Study deck", exact: true }).click(),
    ]);
    await using _reviewCoverage = await rendererCoverage(review);
    review.setDefaultTimeout(10000);
    await review
      .frameLocator("iframe")
      .locator(fsrs ? "#FSRS_status" : "#custom-scheduling-status")
      .waitFor();
    await review.getByRole("button", { name: "Show answer", exact: true }).click();
    const easy = review.getByRole("button", { name: "Easy", exact: true });
    await easy.waitFor();
    if (fsrs) {
      interval = Number((await easy.innerText()).replace(/[^0-9]/g, ""));
      assert.ok(Number.isInteger(interval) && interval > 0 && interval < 30);
    } else assert.match(await easy.innerText(), /12/);
    await Promise.all([review.waitForEvent("close"), easy.click()]);
  } finally {
    await app.close();
  }
  const reopened = openCollection(path);
  try {
    assert.equal(reopened.query("SELECT ivl FROM cards")[0][0], interval);
    assert.equal(reopened.query("SELECT count(*) FROM revlog")[0][0], 1);
    const cid = reopened.query("SELECT id FROM cards")[0][0];
    const data = JSON.parse(reopened.invoke<{ customData: string }>("GetCard", { cid }).customData);
    if (fsrs) {
      assert.equal(data.v, "v6.1.1");
      assert.ok(data.s > 0);
      assert.ok(data.d >= 1 && data.d <= 10);
    } else assert.deepEqual(data, { interval: 12, deck: "Default" });
  } finally {
    reopened.close();
  }
  console.log(
    fsrs
      ? "Packaged FSRS DOM diagnostics, interval and memory data passed."
      : "Packaged custom scheduling displayed and saved the same interval and custom data.",
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
