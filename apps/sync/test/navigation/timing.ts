import type { Page } from "playwright-core";

// Measure inside the renderer. Playwright's actionability retries and
// round trips through Node would otherwise dominate a warm navigation.
// DOM click -> active route + populated, hit-testable content -> next frame.
// The last frame is a paint opportunity, not a hardware display timestamp.
export function navigation(page: Page, repetitions: number) {
  return page.evaluate(async (count) => {
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    async function visit(name: string, selector: string, expected: string, initial = false) {
      const target = document.querySelector<HTMLButtonElement>('[data-destination="' + name + '"]');
      if (!target || target.disabled) throw Error("Missing destination " + name);
      const start = initial ? 0 : performance.now();
      if (!initial) target.click();
      while (performance.now() - start < 15000) {
        await frame();
        const row = document.querySelector<HTMLElement>(selector);
        if (
          !row ||
          row.closest("[inert]") ||
          !row.textContent?.includes(expected) ||
          !row.checkVisibility({ opacityProperty: true, visibilityProperty: true })
        )
          continue;
        const rect = row.getBoundingClientRect();
        const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        if (
          !top ||
          !row.contains(top) ||
          !document.querySelector('[data-destination="' + name + '"][aria-current="page"]')
        )
          continue;
        await frame();
        return performance.now() - start;
      }
      throw Error("No usable " + name + " " + document.body.innerText.slice(0, 250));
    }
    const library = (initial = false) =>
      visit("Deck library", ".queue tbody button[id^=deck-]", "Default", initial);
    const browse = () => visit("Card browser", "[data-browser-row] button[id^=card-]", "Specimen");
    const cold = await library(true);
    const firstBrowser = await browse();
    const firstReturn = await library();
    const browser: number[] = [],
      decks: number[] = [];
    // Only the reconnect trial exposes this control. Split the visits
    // into four offline/online pairs. Keep the Playwright bridge call
    // outside both timed clicks so its latency cannot affect a sample.
    const { setRelayOnline } = window as typeof window & {
      setRelayOnline?: (online: boolean) => Promise<void>;
    };
    let phase = -1;
    for (let i = 0; i < count; i++) {
      if (setRelayOnline && phase !== Math.floor((8 * i) / count)) {
        phase++;
        const online = phase % 2 === 1;
        await setRelayOnline(online);
        if (online) for (let n = 0; n < 8; n++) window.dispatchEvent(new Event("online"));
      }
      browser.push(await browse());
      decks.push(await library());
    }
    const stats = await visit(
      "Statistics",
      '.statistics button[title="Card distributions"]:enabled',
      "",
    );
    return { cold, firstBrowser, firstReturn, stats, browser, decks };
  }, repetitions);
}

// Run searches after the navigation loop so restoring a prior filter
// cannot turn the next browser measurement into a single-row result.
// Start at submission, after typing. Ignore the previous grid until a
// row containing this exact, distinct search term is actually visible.
export async function search(page: Page) {
  await page.locator('[data-destination="Card browser"]').click();
  const field = page.getByRole("searchbox", { name: "Search cards" });
  const samples: number[] = [];
  for (let n = 90001; n <= 90005; n++) {
    const text = "Specimen " + n;
    await field.fill('"' + text + '"');
    samples.push(
      await page.evaluate(async (expected) => {
        const submit = document.querySelector<HTMLButtonElement>(
          'button[aria-label="Submit search"]',
        );
        if (!submit || submit.disabled) throw Error("Search unavailable");
        const start = performance.now();
        submit.click();
        const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        while (performance.now() - start < 10000) {
          await frame();
          const row = document.querySelector<HTMLElement>("[data-browser-row] button[id^=card-]");
          if (!row?.textContent?.includes(expected)) continue;
          const rect = row.getBoundingClientRect();
          if (
            !row.contains(
              document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
            )
          )
            continue;
          await frame();
          return performance.now() - start;
        }
        throw Error("Expected " + expected + " in " + document.body.innerText.slice(0, 300));
      }, text),
    );
  }
  return samples;
}
