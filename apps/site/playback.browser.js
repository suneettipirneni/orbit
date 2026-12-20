import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";

const site = new URL("./public/", import.meta.url);
const installer = {
  url: "https://example.test/Orbit.dmg",
  tag: "v1.0.0",
  notes: "https://example.test/notes",
};

test("the landing page works with reduced motion, missing installers and unavailable codecs", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  const dir = process.env.ORBIT_COVERAGE;
  if (dir) await page.coverage.startJSCoverage({ resetOnNavigation: false });
  let release = installer;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://orbit.test") return route.abort();
    if (url.pathname === "/api/release")
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(release) });
    if (!/^\/(?:[\w-]+\.(js|css))?$/.test(url.pathname)) return route.abort();
    const filename = url.pathname.slice(1) || "index.html";
    return route.fulfill({ path: fileURLToPath(new URL(filename, site)) });
  });
  // Control video events independently of CI's installed decoders. The
  // real page still owns the buttons, observers, chapter links and labels.
  await page.addInitScript(() => {
    const playing = new WeakSet();
    Object.defineProperties(HTMLMediaElement.prototype, {
      // Keep the browser from fetching a codec-dependent clip on assignment.
      src: {
        set(value) {
          this.dataset.clip = value;
        },
        get() {
          return this.dataset.clip;
        },
      },
      duration: {
        get() {
          return 20;
        },
      },
      currentTime: {
        get() {
          return 5;
        },
      },
      paused: {
        get() {
          return !playing.has(this);
        },
      },
      load: { value() {} },
      play: {
        async value() {
          playing.add(this);
          this.dispatchEvent(new Event("play"));
        },
      },
      pause: {
        value() {
          playing.delete(this);
          this.dispatchEvent(new Event("pause"));
        },
      },
    });
  });
  await page.goto("https://orbit.test/");
  await page.locator('#download[href="https://example.test/Orbit.dmg"]').waitFor();
  assert.equal(
    await page.locator("#notes").evaluate((el) => el.parentElement.href),
    installer.notes,
  );
  const video = page.locator(".player video");
  const active = page.locator('.chapters a[aria-current="step"]');
  const first = await active.getAttribute("href");
  await page.locator("#previous").click();
  const chapters = page.locator(".chapters a");
  assert.equal(await active.getAttribute("href"), await chapters.last().getAttribute("href"));
  await page.locator("#next").click();
  assert.equal(await active.getAttribute("href"), first);
  await chapters.nth(1).click();
  assert.equal(await active.getAttribute("href"), await chapters.nth(1).getAttribute("href"));
  assert.equal(await video.getAttribute("src"), null);
  await video.scrollIntoViewIfNeeded();
  await page.locator("#play").click();
  await page.locator('#play[aria-label="Pause tour"]').waitFor();
  await video.dispatchEvent("ended");
  assert.equal(await active.getAttribute("href"), await chapters.nth(1).getAttribute("href"));
  await video.dispatchEvent("error");
  assert.ok(await page.locator(".player").isHidden());
  assert.equal(await active.count(), 0);
  const phone = page.locator("#phone-playback");
  await phone.click();
  await page.getByText("Pause preview", { exact: true }).waitFor();
  await phone.click();
  await page.getByText("Play preview", { exact: true }).waitFor();
  release = null;
  await page.reload();
  await page.getByText("Download source", { exact: true }).waitFor();
  assert.match(await page.locator("#download").getAttribute("href"), /main\.zip$/);
  assert.match(await page.locator("#notice").textContent(), /No Mac installer/);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await video.scrollIntoViewIfNeeded();
  await page.locator('#play[aria-label="Pause tour"]').waitFor();
  await video.dispatchEvent("timeupdate");
  assert.equal(await page.locator(".progress div").evaluate((el) => el.style.width), "25%");
  await video.dispatchEvent("ended");
  assert.equal(await active.getAttribute("href"), await chapters.nth(1).getAttribute("href"));
  await video.dispatchEvent("loadeddata");
  await page.locator(".player canvas").waitFor({ state: "hidden" });
  await page.locator("#previous").click();
  await video.dispatchEvent("loadeddata");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator('#play[aria-label="Play tour"]').waitFor();
  assert.equal(await active.getAttribute("href"), first);
  await page.locator(".player canvas").waitFor({ state: "hidden" });
  if (dir) {
    const scripts = (await page.coverage.stopJSCoverage()).filter((e) =>
      /^https:\/\/orbit\.test\/[\w-]+\.js$/.test(e.url),
    );
    for (const script of scripts)
      script.url = new URL(new URL(script.url).pathname.slice(1), site).href;
    await writeFile(join(dir, randomUUID() + ".json"), JSON.stringify(scripts));
  }
});
