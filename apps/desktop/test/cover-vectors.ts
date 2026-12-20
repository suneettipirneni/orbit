// Run with --write after changing Mac cover art. The default check catches
// stale mobile assets even when no one has opened an iPhone simulator.
import { coverTones } from "../../../packages/contracts/src/deck-art.ts";
import { chromium } from "playwright-core";
import { bundle } from "../../web/test/bundle.ts";
import { mkdir, readFile, writeFile } from "node:fs/promises";
const output = new URL("../../mobile/assets/cover-vectors.json", import.meta.url);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.addStyleTag({
    path: new URL("../../../packages/ui/src/deck-cover.css", import.meta.url).pathname,
  });
  await page.addScriptTag({ content: await bundle("./cover-vectors.tsx") });
  const json = (await page.evaluate<string>("JSON.stringify(OrbitProbe.art,null,2)")) + "\n";
  const write = process.argv.includes("--write");
  const styles = new URL("../../../packages/ui/src/compact-covers.css", import.meta.url);
  const css = await page.evaluate<string>("OrbitProbe.compactCSS");
  if (write) {
    await mkdir(new URL("deck-marks/", output), { recursive: true });
    await writeFile(styles, css);
    await writeFile(output, json);
  } else if ((await readFile(output, "utf8")) !== json || (await readFile(styles, "utf8")) !== css)
    throw Error("Update the cover artwork with node apps/desktop/test/cover-vectors.ts --write");
  await page.addStyleTag({ content: css });
  await page.evaluate(async (tones) => {
    for (const tone of tones) {
      const front = document.querySelector(`#compact [data-cover="${tone}"] .cover-front`);
      if (!front || front.childElementCount) throw Error("Unexpected inline artwork for " + tone);
      const url = getComputedStyle(front, "::before").backgroundImage;
      if (!url.startsWith('url("data:image/svg+xml,')) throw Error("Missing artwork for " + tone);
      const image = new Image();
      image.src = url.slice(5, -2);
      await image.decode();
    }
    for (const front of document.querySelectorAll("#custom .cover-front"))
      if (!front.querySelector("svg")) throw Error("Missing custom artwork");
  }, coverTones);
  for (const tone of coverTones) {
    const path = new URL(`deck-marks/${tone}.png`, output);
    const previous = write ? undefined : await readFile(path, "base64");
    const png = await page.evaluate<string>(
      `OrbitProbe.compactPlate(${JSON.stringify(tone)}, ${JSON.stringify(previous)})`,
    );
    if (!previous) await writeFile(path, Buffer.from(png, "base64"));
  }
} finally {
  await browser.close();
}
