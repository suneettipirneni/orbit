import assert from "node:assert/strict";
import test from "node:test";
import { browserTest, reactPage } from "./react-page.ts";

for (const compiler of [false, true]) {
  test(
    "effects see committed edits without resetting deadlines, compiler " + compiler,
    browserTest,
    async (t) => {
      const page = await reactPage(t, "./effect-events.tsx", compiler);
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 10000));
      const click = (text: string) => page.getByText(text, { exact: true }).click();
      await click("Toggle");
      await page.clock.runFor(600);
      await click("Edit 0");
      await page.keyboard.press("a");
      await page.clock.runFor(500);
      const log = () =>
        page.evaluate(() =>
          Array.from(document.body.childNodes)
            .filter((n) => n.nodeType === Node.TEXT_NODE)
            .map((n) => n.textContent),
        );
      assert.deepEqual(await log(), ["event1", "timer1"]);
      await click("Toggle");
      await page.keyboard.press("a");
      await click("Toggle");
      await click("Toggle");
      await page.clock.runFor(1100);
      assert.deepEqual(await log(), ["event1", "timer1"]);
    },
  );
}
