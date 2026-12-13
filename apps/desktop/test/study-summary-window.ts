import { waitForReviewer } from "./wait-for-reviewer.ts";
import { verifyWindowFrame } from "./window-frame.ts";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import type { ElectronApplication, Page } from "playwright-core";

async function studyCommand(
  runtime: ElectronApplication,
  id: "end-study" | "edit-review-note" | "review-info-current" | "review-info-previous",
) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const invoked = await runtime.evaluate(({ Menu }, id) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById(id);
      if (!item?.enabled) return false;
      item.click();
      return true;
    }, id);
    if (invoked) return;
    await delay(75);
  }
  throw Error("Study command did not become available: " + id);
}

export async function verifyEarlySummary(runtime: ElectronApplication, workspace: Page) {
  await workspace.getByRole("button", { name: "Default", exact: true }).click();
  const openingReviewer = waitForReviewer(runtime);
  await workspace.getByRole("button", { name: "Study Astronomy", exact: true }).click();
  const reviewer = await openingReviewer;
  await reviewer.waitForURL((url) => url.pathname === "/study-review");
  await reviewer.getByRole("heading", { name: "Astronomy", exact: true }).waitFor();
  await reviewer.getByRole("button", { name: "Show answer", exact: true }).waitFor();
  const openingCurrent = runtime.waitForEvent("window");
  await studyCommand(runtime, "review-info-current");
  const current = await openingCurrent;
  await current
    .frameLocator('[data-card-text] iframe[title="Card preview"]')
    .locator("#qa")
    .waitFor();
  const openingPrevious = runtime.waitForEvent("window");
  await studyCommand(runtime, "review-info-previous");
  const previous = await openingPrevious;
  await previous.getByText("No previous card in this session.").waitFor();
  await verifyWindowFrame(current, "review-info");
  await verifyWindowFrame(previous, "review-info");
  await studyCommand(runtime, "review-info-current");
  assert.equal(runtime.windows().filter((page) => page.url().includes("/review-info/")).length, 2);
  await workspace.getByRole("button", { name: "Add note", exact: true }).click();
  const newNote = workspace.getByRole("dialog", { name: "Add note", exact: true });
  const front = newNote.getByRole("textbox", { name: "Front", exact: true });
  await front.fill("An unrelated draft");
  await studyCommand(runtime, "edit-review-note");
  await workspace
    .getByRole("dialog", { name: "Edit review note" })
    .getByRole("button", { name: "Close" })
    .click();
  assert.equal(await front.innerText(), "An unrelated draft");
  await newNote.getByRole("button", { name: "Cancel", exact: true }).click();
  await newNote.getByRole("button", { name: "Discard changes" }).click();
  await newNote.waitFor({ state: "hidden" });
  await studyCommand(runtime, "edit-review-note");
  const editor = workspace.getByRole("dialog", { name: "Edit note" });
  const back = editor.getByRole("textbox", { name: "Back", exact: true });
  await back.fill("Unsaved review edit");
  await studyCommand(runtime, "edit-review-note");
  assert.equal(await back.innerText(), "Unsaved review edit");
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await editor.getByRole("button", { name: "Discard changes" }).click();
  await editor.waitFor({ state: "hidden" });
  for (const action of ["resume", "close"]) {
    const opening = runtime.waitForEvent("window");
    await studyCommand(runtime, "end-study");
    const summary = await opening;
    await summary.getByRole("heading", { name: "Session ended" }).waitFor();
    await summary.getByText("No cards graded", { exact: true }).waitFor();
    assert.equal(await summary.locator(".orbit-planet[data-celebrate]").count(), 0);
    await current.getByText("No current review card.").waitFor();
    assert.equal(await summary.getByRole("button", { name: "Undo last rating" }).count(), 0);
    const closed = summary.waitForEvent("close");
    if (action === "resume") await summary.getByRole("button", { name: "Resume study" }).click();
    else {
      const native = await runtime.browserWindow(summary);
      await native.evaluate((window) => window.close());
      await native.dispose();
    }
    await closed;
    if (action === "resume")
      await current
        .frameLocator('[data-card-text] iframe[title="Card preview"]')
        .locator("#qa")
        .waitFor();
  }
  await workspace.getByRole("button", { name: "Astronomy", exact: true }).click();
  await current.close();
  await previous.close();
  assert.equal(await workspace.getByRole("heading", { name: "Study queue" }).isVisible(), true);
}
