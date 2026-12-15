import assert from "node:assert/strict";
import test from "node:test";
import { reviewFixture } from "./review-fixture.ts";

// Hold the real sandbox's ready message for two paints. The HTTP grade
// has already committed, so there is no pending request or slow network
// to hide the gap between the two presentations.
test(
  "a prepared turn keeps the previous answer visible and inert until its sandbox is ready",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { api, cleanup, engine } = await reviewFixture(t, "local");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(5000);
    const commands: string[] = [];
    page.on("request", (req) => {
      if (req.url().endsWith("/api")) commands.push(req.postDataJSON().command);
    });
    await page.goto(api.url);
    await page.getByRole("button", { name: "Start studying Default" }).click();
    await page.getByRole("button", { name: "Show answer" }).click();
    await page
      .locator('.study-stage[data-rendered="answer"] button[aria-label="Easy"]:enabled')
      .waitFor();
    const result = await page.evaluate(async () => {
      const Original = window.MessageChannel;
      const old = document.querySelector<HTMLIFrameElement>(".study-content iframe")!;
      const samples: boolean[] = [];
      const press = () =>
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "4",
            code: "Digit4",
            bubbles: true,
            cancelable: true,
          }),
        );
      // Intercept just the first ready event from the newly mounted frame.
      // Never alter card content or pretend the sandbox finished early.
      const delayed = new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(Error("No next frame")), 3000);
        window.MessageChannel = class extends Original {
          constructor() {
            super();
            const port = this.port1;
            function hold(event: MessageEvent) {
              if (event.data?.type !== "ready") return;
              port.removeEventListener("message", hold, true);
              event.stopImmediatePropagation();
              function paint() {
                samples.push(
                  !!old.closest("main[inert]") &&
                    old.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
                    !!document.querySelector(
                      '.study-stage[data-rendered="answer"] button[aria-label="Easy"]:disabled',
                    ),
                );
                // A window listener can still receive keys despite inert.
                press();
                if (samples.length < 2) requestAnimationFrame(paint);
                else {
                  window.clearTimeout(timeout);
                  port.dispatchEvent(new MessageEvent("message", { data: event.data }));
                  resolve();
                }
              }
              requestAnimationFrame(paint);
            }
            port.addEventListener("message", hold, true);
          }
        };
      });
      try {
        press();
        await delayed;
        return samples;
      } finally {
        window.MessageChannel = Original;
      }
    });
    assert.deepEqual(result, [true, true]);
    await page
      .locator('.study-stage[data-rendered="question"] button[title="Show answer (Space)"]:enabled')
      .waitFor();
    assert.equal(await page.locator(".study-content iframe").count(), 1);
    assert.equal(commands.filter((command) => command === "gradeStudyCard").length, 1);
    assert.equal((await engine.call("library", {})).reviewed, 1);
  },
);
