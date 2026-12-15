import type { Page } from "playwright-core";

// The previous answer can stay visible briefly while the next sandbox
// starts. Only the active reviewer accepts input. Selecting by title
// alone can match both frames and fail a valid transition in Playwright.
export function activeStudyFrame(page: Page) {
  return page.frameLocator('main:not([inert]) iframe[title="Study card"]');
}
