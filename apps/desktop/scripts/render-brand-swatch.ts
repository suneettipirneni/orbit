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
  await page.getByRole("heading", { name: "Orbit design system" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const [mode, color] of [
    ["Light", "#0966d8"],
    ["Dark", "#096bdc"],
  ]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    assert.equal(
      await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--brand-action").trim(),
      ),
      color,
    );
    assert.ok((await page.locator("#direction").innerText()).toLowerCase().includes(color));
  }
  const session = page.getByRole("region", { name: "Next study session" });
  for (const deck of ["Geology", "Natural history"]) {
    await session.getByRole("button", { name: "Start studying " + deck }).click();
  }
  await session.getByRole("heading", { name: "All caught up" }).waitFor();
  await page.getByRole("button", { name: "Reset sample" }).click();
  const table = page.getByRole("table", { name: "Sample review counts" });
  const sort = table.getByRole("button", { name: "Reviews" });
  await sort.click();
  assert.equal(await table.locator("tbody th").first().innerText(), "Natural history");
  await table.getByRole("button", { name: "Astronomy" }).click();
  assert.equal(await table.locator("tr[data-state=selected] th").innerText(), "Astronomy");
  assert.ok(
    await table.evaluate((table) => {
      const viewport = table.parentElement!;
      return (
        viewport.scrollTop > 0 &&
        Math.abs(
          viewport.getBoundingClientRect().top -
            table.querySelector("th")!.getBoundingClientRect().top,
        ) <= 1
      );
    }),
  );
  await sort.click();
  const reviewer = page.locator("#review");
  await reviewer.getByRole("button", { name: "Show answer" }).click();
  await reviewer.getByText("Proxima Centauri").waitFor();
  await reviewer.getByRole("button", { name: "Good", exact: true }).click();
  await reviewer.getByText("Good selected").waitFor();
  await reviewer.getByRole("button", { name: "Show answer" }).click();
  const metric = page.getByRole("button", { name: "Reviews 48" });
  const total = metric.locator(".metric-total");
  assert.deepEqual(
    await total.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.fontSize, style.lineHeight, style.fontWeight];
    }),
    ["26px", "32px", "600"],
  );
  assert.ok(
    await page.evaluate(
      async () => (await document.fonts.load('500 16px "Inter Variable"')).length > 0,
    ),
  );
  const titleStyle = await session.getByRole("heading").evaluate((el) => {
    const { fontFamily, fontSize, fontWeight } = getComputedStyle(el);
    return { fontFamily, fontSize, fontWeight };
  });
  assert.match(titleStyle.fontFamily, /-apple-system|system-ui/);
  assert.equal(titleStyle.fontSize, "26px");
  assert.equal(titleStyle.fontWeight, "600");
  const specimen = (role: string) => page.locator("dt").filter({ hasText: role }).locator("+ dd");
  for (const [role, size, leading] of [
    ["Screen or deck title", "18px", "24px"],
    ["Dialog title", "16px", "24px"],
    ["Section heading", "13px", "20px"],
    ["Study prompt", "26px", "36px"],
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
  await page.getByRole("button", { name: /^Review time \d/ }).click();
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
