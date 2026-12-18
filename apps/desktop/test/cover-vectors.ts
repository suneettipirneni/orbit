// Run with --write after changing Mac cover art. The default check catches
// stale mobile assets even when no one has opened an iPhone simulator.
import { chromium } from "playwright-core";
import { bundle } from "../../web/test/bundle.ts";
import { readFile, writeFile } from "node:fs/promises";
const output = new URL("../../mobile/assets/cover-vectors.json", import.meta.url);
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.addStyleTag({
    path: new URL("../../../packages/ui/src/deck-cover.css", import.meta.url).pathname,
  });
  await page.addScriptTag({ content: await bundle("./cover-vectors.tsx") });
  const json = (await page.evaluate<string>("JSON.stringify(OrbitProbe.art,null,2)")) + "\n";
  if (process.argv.includes("--write")) await writeFile(output, json);
  else if ((await readFile(output, "utf8")) !== json)
    throw Error(
      "Update the iOS cover artwork with node apps/desktop/test/cover-vectors.ts --write",
    );
} finally {
  await browser.close();
}
