import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Browser, Page } from "playwright-core";

async function nativePageWith(browser: Browser, selector: string) {
  const deadline = Date.now() + 15000;
  do {
    for (const page of browser.contexts().flatMap((context) => context.pages())) {
      if (
        await page
          .locator(selector)
          .isVisible()
          .catch(() => false)
      )
        return page;
    }
    await delay(100);
  } while (Date.now() < deadline);
  throw Error("Review window did not show " + selector);
}

export async function verifyReviewDrilldown(workspace: Page, directory: string) {
  await workspace.getByRole("button", { name: "Deck library", exact: true }).click();
  await workspace.getByRole("button", { name: "Finder astronomy", exact: true }).click();
  const opening = workspace.context().waitForEvent("page");
  await workspace.getByRole("button", { name: "Study deck", exact: true }).click();
  const reviewer = await opening;
  await reviewer.waitForURL(/\/study-review\?/);
  const reveal = reviewer.getByRole("button", { name: /Show answer/ });
  await reveal.click();
  const face = reviewer.frameLocator('iframe[title="Study card"]');
  await face.locator("#qa").filter({ hasText: "Saturn" }).waitFor();
  const easy = reviewer.getByRole("button", { name: /^Easy/ });
  await easy.waitFor();
  const grades = await reviewer.locator("[data-rating] button").evaluateAll((buttons) =>
    buttons.map((button) => ({
      fill: getComputedStyle(button).backgroundColor,
      icon: getComputedStyle(button.querySelector(".rating-mark")!).color,
      left: button.getBoundingClientRect().left,
      right: button.getBoundingClientRect().right,
    })),
  );
  assert.equal(new Set(grades.map((grade) => grade.fill)).size, 4);
  assert.ok(grades.every((grade) => grade.icon === "rgb(255, 255, 255)"));
  assert.ok(grades.every((grade, i) => i === 0 || grade.left - grades[i - 1].right >= 4));
  await reviewer.getByRole("button", { name: "Edit note" }).click();
  const editor = workspace.getByRole("dialog", { name: "Edit note" });
  const back = editor.getByRole("textbox", { name: "Back", exact: true });
  assert.equal(await back.innerText(), "Saturn");
  const answer = "Saturn is one of four planets with rings.";
  await back.fill(answer);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await editor.waitFor({ state: "hidden" });
  await face.locator("#qa").filter({ hasText: answer }).waitFor();
  await easy.click();
  const card = "Which planet has rings?";
  const electron = workspace.context().browser();
  assert.ok(electron);
  const summary = await nativePageWith(electron, ".rating-distribution");
  assert.equal(new URL(summary.url()).pathname, "/review-summary");
  assert.notEqual(summary, workspace);
  // The card that completed the queue remains available to the previous-card inspector.
  const positions = await workspace.evaluate(async () => {
    return Promise.all(
      (["current", "previous"] as const).map(async (position) => {
        const response = await fetch("/api", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + sessionStorage.getItem("orbit-session"),
          },
          body: JSON.stringify({ command: "reviewCardInfo", input: { position } }),
        });
        if (!response.ok) throw Error("Unable to inspect " + position + " review card.");
        const info = await response.json();
        return info?.question ?? null;
      }),
    );
  });
  assert.deepEqual(positions, [null, card]);
  const restored = workspace.context().waitForEvent("page");
  await summary.getByRole("button", { name: "Undo last rating" }).click();
  const nextReview = await restored;
  await nextReview.getByRole("button", { name: /Show answer/ }).click();
  const reopened = workspace.context().waitForEvent("page");
  await nextReview.getByRole("button", { name: /^Easy/ }).click();
  const completed = await reopened;
  await completed.getByRole("heading", { name: "Session complete" }).waitFor();
  const totals = completed.locator(".session-totals");
  for (const label of ["Cards", "Answers"]) {
    const value = totals.locator("div").filter({ hasText: label }).locator("dd");
    assert.equal(await value.innerText(), "1");
  }
  assert.ok(await totals.getByText("Study time").isVisible());
  await completed.screenshot({ path: join(directory, "session-complete.png"), scale: "css" });
  await completed.setViewportSize({ width: 390, height: 640 });
  assert.ok(await completed.getByRole("button", { name: "Close window" }).isVisible());
  assert.ok(await completed.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await browseResults(completed, workspace, card);
}

async function browseResults(summary: Page, workspace: Page, card: string) {
  assert.equal(await summary.getByRole("button", { name: "Browse cards rated Again" }).count(), 0);
  await summary.getByRole("button", { name: "Browse cards rated Easy" }).click();
  await workspace.getByText("1 matching card", { exact: true }).waitFor();
  await workspace.getByRole("button", { name: card, exact: true }).waitFor();
  const search = workspace.getByRole("searchbox", { name: "Search cards" });
  const query = await search.inputValue();
  assert.match(query, /^cid:\d+$/);
  await search.fill("deck:missing");
  await search.press("Enter");
  await workspace.getByText("No cards match this search.", { exact: true }).waitFor();
  await summary.getByRole("button", { name: "Browse cards", exact: true }).click();
  await workspace.getByRole("button", { name: card, exact: true }).waitFor();
  assert.equal(await search.inputValue(), query);
  assert.ok(await summary.getByRole("button", { name: "Undo last rating" }).isEnabled());
  const closed = summary.waitForEvent("close");
  await summary.getByRole("button", { name: "Close window" }).click();
  await closed;
  await workspace.getByRole("button", { name: "Statistics", exact: true }).click();
  await workspace.getByRole("tab", { name: "Review responses", exact: true }).click();
  await workspace.getByRole("button", { name: "Browse cards rated Easy in this period" }).click();
  await workspace.getByRole("button", { name: card, exact: true }).waitFor();
  await workspace.getByText("1 matching card", { exact: true }).waitFor();
}
