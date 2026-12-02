import type { Page } from "playwright-core";
import type { CardScope } from "@orbit/contracts";

export async function chooseBrowserView(page: Page, scope: CardScope, mode: "cards" | "notes") {
  const picker = page.getByRole("combobox", { name: "Browser view", exact: true });
  const tab = page.getByRole("button", { name: `Show ${scope} ${mode}`, exact: true });
  // Resolve the visible control at click time: switching modes can change the container width.
  const control = picker.or(tab).filter({ visible: true }).first();
  for (let attempt = 0; ; attempt++) {
    try {
      await control.click({ timeout: 2000 });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
  await page.waitForFunction(
    ({ scope, mode }) =>
      [...document.querySelectorAll('[role="listbox"]')].some((el) => el.getClientRects().length) ||
      document
        .querySelector(`[aria-label="Show ${scope} ${mode}"]`)
        ?.getAttribute("aria-pressed") === "true",
    { scope, mode },
  );
  const list = page.getByRole("listbox").last();
  if (await list.isVisible()) {
    await list.locator(`[role="option"][data-value="${scope}"]`).click();
    await list.waitFor({ state: "hidden" });
  }
}
