import type { Page } from "playwright-core";

// Measure inside the renderer. Playwright's actionability retries and
// round trips through Node would otherwise dominate a warm navigation.
// DOM click -> active route + populated, hit-testable content -> next frame.
// The last frame is a paint opportunity, not a hardware display timestamp.
export function navigation(page: Page, repetitions: number) {
  const settled = process.env.ORBIT_NAV_SETTLED === "1";
  const paced = process.env.ORBIT_NAV_PACED === "1";
  return page.evaluate(
    async ({ count, settled, paced, frames }) => {
      // Back-to-back frame callbacks start each click at the same point in
      // the refresh cycle. Sweep a full 60 Hz interval between warm clicks.
      const dwell = (step: number) =>
        new Promise<void>((resolve) => setTimeout(resolve, 120 + ((step * 7) % 17)));
      const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      async function visit(name: string, selector: string, expected: string, initial = false) {
        const target = document.querySelector<HTMLButtonElement>(
          '[data-destination="' + name + '"]',
        );
        if (!target || target.disabled) throw Error("Missing destination " + name);
        function populated() {
          if (
            settled &&
            name === "Card browser" &&
            (!document.querySelector(".inline-card-preview iframe") ||
              document.querySelector('[aria-label="Rendering card"]'))
          )
            return false;
          if (
            settled &&
            name === "Deck library" &&
            !document.querySelector(".study-outlook .outlook-series")
          )
            return false;
          if (target?.getAttribute("aria-current") !== "page") return false;
          const row = document.querySelector<HTMLElement>(selector);
          return row &&
            !row.closest("[inert],[aria-hidden=true]") &&
            row.textContent?.includes(expected)
            ? row
            : false;
        }
        function usable() {
          const row = populated();
          if (!row || !row.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            return false;
          const rect = row.getBoundingClientRect();
          return row.contains(
            document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
          );
        }
        // A hit test in a mutation callback can force layout. Only do this
        // in the diagnostic pass, never in the main frame timing runs.
        let ready: number | undefined;
        const mark =
          frames && warm
            ? "orbit-nav:" +
              (name === "Deck library" ? "library" : "browser") +
              ":" +
              serial++ +
              ":"
            : "";
        const observer =
          tracing || mark
            ? new MutationObserver(() => {
                if (mark && populated()) {
                  performance.mark(mark + "dom");
                  observer?.disconnect();
                } else if (tracing && usable()) {
                  ready = performance.now() - start;
                  observer?.disconnect();
                }
              })
            : undefined;
        observer?.observe(document.body, { attributes: true, childList: true, subtree: true });
        const start = initial ? 0 : performance.now();
        if (mark) performance.mark(mark + "click");
        if (!initial) target.click();
        while (performance.now() - start < 15000) {
          await frame();
          if (!usable()) continue;
          observer?.disconnect();
          hitTestMs = ready ?? performance.now() - start;
          await frame();
          if (mark) performance.mark(mark + "end");
          return performance.now() - start;
        }
        observer?.disconnect();
        throw Error("No usable " + name + " " + document.body.innerText.slice(0, 250));
      }
      let warm = false,
        serial = 0;
      let tracing = false;
      let hitTestMs = 0;
      const library = (initial = false) =>
        visit("Deck library", ".queue tbody button[id^=deck-]", "Default", initial);
      const browse = () =>
        visit("Card browser", "[data-browser-row] button[id^=card-]", "Specimen");
      const cold = await library(true);
      const firstBrowser = await browse();
      const firstReturn = await library();
      const browser: number[] = [],
        decks: number[] = [];
      // Only the reconnect trial exposes this control. Split the visits
      // into four offline/online pairs. Keep the Playwright bridge call
      // outside both timed clicks so its latency cannot affect a sample.
      const { setRelayOnline, orbitNavigationStep } = window as typeof window & {
        orbitNavigationStep?: (
          route?: string,
          hitTestMs?: number,
          populated?: boolean,
        ) => Promise<void>;
        setRelayOnline?: (online: boolean) => Promise<void>;
      };
      tracing = !!orbitNavigationStep;
      if (orbitNavigationStep) await orbitNavigationStep();
      warm = true;
      let phase = -1;
      for (let i = 0; i < count; i++) {
        if (setRelayOnline && phase !== Math.floor((8 * i) / count)) {
          phase++;
          const online = phase % 2 === 1;
          await setRelayOnline(online);
          if (online) for (let n = 0; n < 8; n++) window.dispatchEvent(new Event("online"));
        }
        if (paced) await dwell(i * 2);
        browser.push(await browse());
        if (orbitNavigationStep)
          await orbitNavigationStep(
            "browser",
            hitTestMs,
            !!document.querySelector(".inline-card-preview iframe") &&
              !document.querySelector('[aria-label="Rendering card"]'),
          );
        if (paced) await dwell(i * 2 + 1);
        decks.push(await library());
        if (orbitNavigationStep)
          await orbitNavigationStep(
            "library",
            hitTestMs,
            !!document.querySelector(".study-outlook .outlook-series"),
          );
      }
      warm = false;
      const stats = await visit(
        "Statistics",
        '.statistics button[title="Card distributions"]:enabled',
        "",
      );
      return { cold, firstBrowser, firstReturn, stats, browser, decks };
    },
    { count: repetitions, settled, paced, frames: process.env.ORBIT_NAV_FRAMES === "1" },
  );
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
