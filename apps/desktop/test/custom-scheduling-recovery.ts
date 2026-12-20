import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";

const sources = process.argv.includes("--loop")
  ? ["while (true) {}"]
  : ['throw Error("Broken scheduling rule");', "await new Promise(() => {});"];
for (const source of sources) {
  const directory = await mkdtemp(join(tmpdir(), "orbit-scheduling-recovery-"));
  const path = join(directory, "User 1", "collection.anki2");
  try {
    const core = openCollection(path, { create: true });
    try {
      const note = core.invoke<{ fields: string[] }>(
        "NewNote",
        core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" }),
      );
      note.fields = ["Recovery question", "Recovery answer"];
      core.invoke("AddNote", { deckId: 1, note });
      core.invoke("SetConfigString", { key: "CARD_STATE_CUSTOMIZER", value: source });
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
      await page.getByRole("button", { name: "Default", exact: true }).click();
      async function startReview() {
        const [review] = await Promise.all([
          waitForReviewer(app),
          page.getByRole("button", { name: "Study deck", exact: true }).click(),
        ]);
        review.setDefaultTimeout(15000);
        return review;
      }
      const review = await startReview();
      const alert = review.getByRole("alert");
      await alert.waitFor();
      assert.match(
        await alert.innerText(),
        source.startsWith("throw") ? /Broken scheduling rule/ : /did not finish/,
      );
      assert.equal(
        await review.getByRole("button", { name: "Show answer", exact: true }).isDisabled(),
        true,
      );
      await review.keyboard.press("Space");
      assert.equal(await review.getByRole("button", { name: "Good", exact: true }).count(), 0);
      // Closing the failed review must not grade or poison the next session.
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()
          .find((window) => window.webContents.getURL().includes("/study-review"))!
          .close();
      });
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page
        .getByRole("navigation", { name: "Preferences", exact: true })
        .getByRole("button", { name: "Collection", exact: true })
        .click();
      await page.getByRole("button", { name: "Edit rules", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Custom scheduling", exact: true });
      await dialog
        .getByRole("textbox", { name: "Custom scheduling JavaScript", exact: true })
        .fill("states.easy.normal.review.scheduledDays = 14; customData.easy.fixed = true;");
      await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Deck library", exact: true }).click();
      await page.getByRole("button", { name: "Default", exact: true }).click();
      const recovered = await startReview();
      await recovered.getByRole("button", { name: "Show answer", exact: true }).click();
      const easy = recovered.getByRole("button", { name: "Easy", exact: true });
      assert.match(await easy.innerText(), /14/);
      await Promise.all([recovered.waitForEvent("close"), easy.click()]).catch(async (error) => {
        console.error(await recovered.locator("body").innerText());
        throw error;
      });
    } finally {
      await app.close();
    }
    const reopened = openCollection(path);
    try {
      assert.equal(
        reopened.query("SELECT count(*) FROM revlog")[0][0],
        1,
        "Failed scripts must not write reviews",
      );
      assert.equal(reopened.query("SELECT ivl FROM cards")[0][0], 14);
    } finally {
      reopened.close();
    }
    console.log(
      "Packaged scheduling recovered after " +
        (source.startsWith("throw")
          ? "a thrown error"
          : source.startsWith("while")
            ? "a synchronous infinite loop"
            : "an unfinished promise"),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
