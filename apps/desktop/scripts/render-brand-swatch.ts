import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { chromium } from "playwright-core";

const directory = fileURLToPath(new URL("../../../design/", import.meta.url));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    offline: true,
    deviceScaleFactor: 1,
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(pathToFileURL(join(directory, "brand-guide.html")).href);
  await page.getByRole("heading", { name: "Orbit brand guide" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const metric = page.getByRole("button", { name: "Reviews, 48" });
  const total = metric.locator(".metric-total");
  assert.deepEqual(
    await total.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.fontSize, style.lineHeight, style.fontWeight];
    }),
    ["22px", "28px", "500"],
  );
  assert.ok(await page.evaluate(() => document.fonts.check('500 16px "Inter Variable"')));
  const specimen = (role: string) => page.locator("dt").filter({ hasText: role }).locator("+ dd");
  for (const [role, size, leading] of [
    ["Screen or dialog", "18px", "24px"],
    ["Section heading", "14px", "20px"],
    ["Study prompt", "20px", "30px"],
  ]) {
    const actual = await specimen(role).evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.fontSize, style.lineHeight];
    });
    assert.deepEqual(actual, [size, leading], role);
  }
  const studyProse = page.locator("dt").filter({ hasText: "Study prose" }).locator("+ dd");
  assert.equal(await studyProse.evaluate((el) => getComputedStyle(el).fontSize), "16px");
  const trend = await metric.locator("svg").boundingBox();
  assert.ok(trend && trend.width >= 72);
  await page.getByRole("button", { name: /^Review time,/ }).click();
  assert.equal(await metric.getAttribute("aria-pressed"), "false");
  await metric.click();
  await page.getByLabel("Deck name", { exact: true }).focus();
  await page.addStyleTag({ content: ".guide aside { position: static; }" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: join(directory, "design-swatch.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.pdf({
    path: join(directory, "design-swatch.pdf"),
    printBackground: true,
    preferCSSPageSize: true,
    tagged: true,
    outline: true,
  });
  await page.setViewportSize({ width: 320, height: 680 });
  assert.equal(await studyProse.evaluate((el) => getComputedStyle(el).fontSize), "16px");
  assert.ok(await metric.locator("svg").isHidden());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log(
    "Rendered design/design-swatch.png and design/design-swatch.pdf from the offline guide.",
  );
} finally {
  await browser.close();
}
