import type { Page } from "playwright-core";

// The previous answer can stay visible briefly while the next sandbox
// starts. Only the active reviewer accepts input. Selecting by title
// alone can match both frames and fail a valid transition in Playwright.
export function activeStudyFrame(page: Page) {
  return page.frameLocator('main:not([inert]) iframe[title="Study card"]');
}

// A short card can move the footer after the iframe reports its height.
// Activate the real button by keyboard so a pointer can't land at the
// previous position. Only the live, rendered question can accept input.
export async function revealStudyAnswer(page: Page) {
  const show = page
    .locator('main:not([inert]) .study-stage[data-rendered="question"]')
    .getByRole("button", { name: "Show answer", exact: true, disabled: false });
  await show.waitFor();
  await show.press("Enter");
}
