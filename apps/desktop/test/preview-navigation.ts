import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import assert from "node:assert/strict";
import type { ElectronApplication, Page } from "playwright-core";

const question = (page: Page, text: string) =>
  page.frameLocator('iframe[title="Card content"]').getByText(text, { exact: true });

export async function verifyPreviewNavigation(browser: Page, viewer: Page, original: string) {
  const labels = await browser.locator("tbody [data-column=question] button").allTextContents();
  const start = labels.indexOf(original);
  assert.notEqual(start, -1);
  const direction = start + 1 < labels.length ? 1 : -1;
  const button = viewer.getByRole("button", {
    name: direction === 1 ? "Next card" : "Previous card",
    exact: true,
  });
  await button.click();
  const adjacent = question(viewer, labels[start + direction]);
  await adjacent.waitFor();
  await adjacent.click();
  if (direction === -1) {
    await viewer.keyboard.press("ArrowRight");
    await viewer.getByRole("button", { name: "Show front" }).waitFor();
  }
  await viewer.keyboard.press(direction === 1 ? "ArrowLeft" : "ArrowRight");
  await question(viewer, original).waitFor();
  assert.ok(await viewer.getByRole("button", { name: "Show back" }).isEnabled());
}

export async function verifyCheckedPreview(browser: Page, runtime: ElectronApplication) {
  const rows = browser.locator(".card-grid tbody tr");
  const selected = [
    await rows.nth(0).locator("[data-column=question] button").innerText(),
    await rows.nth(2).locator("[data-column=question] button").innerText(),
  ];
  for (const i of [2, 0]) await rows.nth(i).getByRole("checkbox").click();
  const popup = runtime.waitForEvent("window", { timeout: 12000 });
  await browser
    .getByRole("group", { name: "Selected card actions" })
    .getByRole("button", { name: "Preview", exact: true })
    .click();
  const viewer = await popup;
  try {
    await question(viewer, selected[0]).waitFor();
    // Make both the initial preferences read and the face independently slow.
    let showWindow!: () => void;
    let showFace!: () => void;
    const preferences = new Promise<void>((done) => (showWindow = done));
    const face = new Promise<void>((done) => (showFace = done));
    await viewer.route("**/api", async (route) => {
      const { command } = route.request().postDataJSON();
      if (command === "previewPreferences") await preferences;
      if (command === "previewFace") await face;
      await route.continue();
    });
    try {
      await viewer.reload();
      const skeleton = viewer.getByRole("status", { name: "Loading card" });
      await skeleton.waitFor();
      assert.equal(await viewer.getByText(/Opening preview/i).count(), 0);
      showWindow();
      const flip = viewer.getByRole("button", { name: "Show back" });
      await flip.waitFor();
      assert.ok(await flip.isDisabled());
      assert.ok(await skeleton.isVisible());
      showFace();
      await question(viewer, selected[0]).waitFor();
      await skeleton.waitFor({ state: "hidden" });
    } finally {
      showWindow();
      showFace();
      await viewer.unroute("**/api");
    }
    const nav = viewer.getByRole("navigation", { name: "Preview cards" });
    await nav.getByText("1 of 2").waitFor();
    assert.ok(await nav.getByRole("button", { name: "Previous card" }).isDisabled());
    await nav.getByRole("button", { name: "Next card" }).click();
    await question(viewer, selected[1]).waitFor();
    await nav.getByText("2 of 2").waitFor();
    assert.ok(await nav.getByRole("button", { name: "Next card" }).isDisabled());
  } finally {
    await viewer.close();
  }
  await browser.getByRole("button", { name: "Clear selection" }).click();
}

export function scheduleSnapshot(profile: string) {
  const db = new DatabaseSync(join(profile, "collection.anki2"), { readOnly: true });
  try {
    return {
      cards: db.prepare("select * from cards order by id").all(),
      reviews: db.prepare("select * from revlog order by id").all(),
    };
  } finally {
    db.close();
  }
}
