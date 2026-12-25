import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki.js/node";
import { root } from "@orbit/collection";

const paragraph = "The Moon rotates once relative to the stars as it orbits Earth. ";
const cases: { name: string; type: string; fields: Record<string, string> }[] = [
  {
    name: "observations",
    type: "Basic",
    fields: {
      Front:
        "<p>Which site had the clearest view of the night sky?</p>" +
        "<table><caption>Field observations · December 12</caption>" +
        "<thead><tr><th>Station</th><th>Altitude (m)</th><th>Cloud cover</th><th>Visibility (km)</th></tr></thead>" +
        "<tbody>" +
        [
          ["Lake basin", 824, "32%", 14],
          ["South ridge", 2020, "4%", 38],
          ["Aspen grove", 1510, "18%", 23],
          ["East pass", 1856, "8%", 31],
        ]
          .map(
            ([site, elevation, cloud, visibility]) =>
              `<tr><th scope="row">${site}</th><td>${elevation}</td><td>${cloud}</td><td>${visibility}</td></tr>`,
          )
          .join("") +
        "</tbody></table>",
      Back: "<h3>South ridge</h3><p>Only <strong>4%</strong> of the sky was covered. Visibility reached <strong>38 km</strong>, the longest sightline of the four stations.</p>",
    },
  },
  {
    name: "data",
    type: "Basic",
    fields: {
      Front:
        "<p>Compare the observing stations.</p><table><tbody>" +
        Array.from(
          { length: 4 },
          (_, row) =>
            "<tr>" +
            Array.from(
              { length: 10 },
              (_, column) => `<td>Station&nbsp;${column + 1} / ${row + 1}</td>`,
            ).join("") +
            "</tr>",
        ).join("") +
        "</tbody></table>",
      Back:
        "<pre><code>observations = [" +
        Array.from({ length: 80 }, (_, i) => i).join(", ") +
        "]</code></pre><p>Last station: South ridge.</p>",
    },
  },
  {
    name: "languages",
    type: "Basic",
    fields: {
      Front: '<div dir="rtl" lang="ar">متى يكتمل القمر؟</div>',
      Back: "<ruby>満月<rt>まんげつ</rt></ruby><p>🌕</p>",
    },
  },
  {
    name: "typed",
    type: "Basic (type in the answer)",
    fields: { Front: "Name our planet.", Back: "Earth" },
  },
  {
    name: "identifier",
    type: "Basic",
    fields: {
      Front: "Identify this catalog entry: " + "ABCDEFGHIJ".repeat(48),
      Back: "Catalog identifiers are case-sensitive.",
    },
  },
  {
    name: "long",
    type: "Basic",
    fields: {
      Front: "Compare the observing periods.",
      Back: `<p>${paragraph.repeat(4)}</p>`.repeat(24) + "<p>End of observation.</p>",
    },
  },
  {
    name: "figure",
    type: "Basic",
    fields: {
      Front:
        '<figure><img src="lunar-phases.png" width="1200"><figcaption>Phases as seen from Earth</figcaption></figure>',
      Back: "Waxing crescent, first quarter, waxing gibbous, full Moon.",
    },
  },
  {
    name: "video",
    type: "Basic",
    fields: {
      Front:
        '<p>Watch the phase sequence.</p><video width="1280" controls muted preload="auto" src="lunar-phases.webm"></video>',
      Back: "The illuminated part changes as the Moon orbits Earth.",
    },
  },
  {
    name: "cloze",
    type: "Cloze",
    fields: {
      Text: "<p>A {{c1::lunar eclipse::event}} happens when Earth comes between the Sun and Moon.</p><p>Earth casts a shadow on the {{c1::part of the lunar surface that would otherwise receive direct sunlight}}.</p>",
      "Back Extra": '<img src="lunar-phases.png">',
    },
  },
  {
    name: "math",
    type: "Basic",
    fields: {
      Front: String.raw`Which relationship gives the orbital period? \[T^2={4\pi^2 a^3 \over GM}\]`,
      Back: String.raw`For fixed mass, \(T\propto a^{3/2}\).`,
    },
  },
];
const output = process.env.ORBIT_SCREENSHOT_DIR ?? join(tmpdir(), "orbit-review-content-current");
await mkdir(output, { recursive: true });
for (const sample of cases) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(sample.name)) continue;
  const profile = await mkdtemp(join(tmpdir(), "orbit-review-content-"));
  try {
    const collection = await openAnkiCollection(join(profile, "User 1", "collection.anki2"), {
      create: true,
    });
    try {
      const type = (await collection.noteTypes()).find((type) => type.name === sample.type)!;
      for (const file of ["lunar-phases.png", "lunar-phases.webm"]) {
        await collection.writeMedia(
          file,
          await readFile(join(root, "apps/desktop/test/fixtures", file)),
        );
      }
      await collection.addNote({
        deckId: 1,
        noteTypeId: type.id,
        fields: sample.fields,
      });
    } finally {
      await collection.close();
    }
    const app = await _electron.launch({
      colorScheme: null,
      ...desktopLaunch,
      env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
    });
    try {
      const page = await app.firstWindow();
      await using _coverage = await rendererCoverage(page);
      const light = process.env.ORBIT_SCREENSHOT_THEME !== "dark";
      if (!light) {
        await page.getByRole("button", { name: "Settings", exact: true }).click();
        await page.getByRole("button", { name: "Dark", exact: true }).click();
        await page.locator("html[data-theme=dark]").waitFor();
        await page.getByRole("button", { name: "Deck library", exact: true }).click();
      }
      await page.getByRole("button", { name: "Default", exact: true }).click();
      const [review] = await Promise.all([
        waitForReviewer(app),
        page.getByRole("button", { name: "Study deck", exact: true }).click(),
      ]);
      await using _reviewCoverage = await rendererCoverage(review);
      const window = await app.browserWindow(review);
      const frame = review.frameLocator('iframe[title="Study card"]');
      await frame.locator("#qa").waitFor();
      if (sample.name === "typed") await frame.locator("#typeans").fill("Erth");
      if (sample.name === "video") {
        await frame.locator("video").evaluate(async (video: HTMLVideoElement) => {
          await video.play();
          await new Promise<void>((resolve) =>
            video.addEventListener("timeupdate", () => resolve(), { once: true }),
          );
          video.pause();
          assertVideo(video);
          function assertVideo(element: HTMLVideoElement) {
            if (!element.videoWidth || element.currentTime <= 0)
              throw Error("Video did not decode and advance");
          }
        });
      }
      for (const side of ["front", "back"]) {
        if (side === "back") {
          await review.getByRole("button", { name: "Show answer", exact: true }).click();
          await review.getByRole("button", { name: "Good", exact: true }).waitFor();
        }
        for (const width of [1440, 400]) {
          await window.evaluate(
            (win, width) => win.setContentSize(width, width === 400 ? 650 : 900),
            width,
          );
          await review.waitForFunction((width) => innerWidth === width, width);
          await review.waitForFunction(
            (width) =>
              document.querySelector(".study-stage")?.hasAttribute("data-grouped") === width >= 720,
            width,
          );
          await review.evaluate(() => document.fonts.ready);
          const palette = await frame.locator(".orbit-face").evaluate((el) => ({
            ink: getComputedStyle(el).color,
            surface: getComputedStyle(el).backgroundColor,
          }));
          assert.deepEqual(
            palette,
            light
              ? { ink: "rgb(26, 26, 30)", surface: "rgb(255, 255, 255)" }
              : { ink: "rgb(246, 245, 247)", surface: "rgb(36, 36, 39)" },
          );
          const overflow = await review.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          );
          assert.equal(
            overflow,
            false,
            `${sample.name} ${side} ${width}: outer horizontal overflow`,
          );
          if (side === "back") {
            const grades = review.locator(".study-grade button");
            assert.equal(await grades.count(), 4);
            const fills = await grades.evaluateAll((buttons) =>
              buttons.map((button) => getComputedStyle(button).backgroundColor),
            );
            assert.equal(new Set(fills).size, 4, "Every grade has its own solid fill");
            assert.ok(
              await grades.evaluateAll((buttons) =>
                buttons.every((button) => button.scrollWidth <= button.clientWidth + 1),
              ),
              "Rating content fits at " + width,
            );
          }
          if (sample.name === "figure" || (sample.name === "cloze" && side === "back")) {
            assert.equal(
              await frame
                .locator("img")
                .first()
                .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
              true,
            );
          }
          if (sample.name === "observations" || sample.name === "data") {
            const scroller = frame.locator(".orbit-table-scroll");
            const layout = await scroller.evaluate((el) => ({
              pageFits: document.documentElement.scrollWidth <= innerWidth,
              wide: el.scrollWidth > el.clientWidth,
              numbers: el.querySelectorAll(".orbit-number").length,
              headers: el.querySelectorAll("th").length,
              rowFills: Array.from(
                el.querySelectorAll("tbody tr:not(:hover, :focus-within) > td:first-of-type"),
                (cell) => getComputedStyle(cell).backgroundColor,
              ),
            }));
            assert.ok(layout.pageFits, JSON.stringify(layout));
            assert.equal(new Set(layout.rowFills).size, 1, "Table rows use one resting fill");
            if (sample.name === "observations") {
              assert.equal(layout.numbers, 15);
              assert.equal(layout.headers, 8);
            } else {
              assert.equal(layout.headers, 0);
              if (width === 400) assert.ok(layout.wide);
            }
            if (layout.wide) {
              await scroller.press("ArrowRight");
              await review.waitForTimeout(250);
              assert.ok(await scroller.evaluate((el) => el.scrollLeft > 0));
              await scroller.evaluate((el) => {
                el.scrollLeft = 0;
                (el as HTMLElement).blur();
              });
            }
          }
          if (sample.name === "math") {
            const equation = frame.locator('mjx-container[display="true"]').first();
            await equation.waitFor();
            const geometry = await equation.evaluate((element) => ({
              height: element.clientHeight,
              scroll: element.scrollHeight,
              overflow: getComputedStyle(element).overflowY,
            }));
            assert.equal(geometry.overflow, "hidden");
            assert.ok(geometry.scroll <= geometry.height + 1, JSON.stringify(geometry));
          }
          if (sample.name === "cloze") assert.ok((await frame.locator(".cloze").count()) >= 2);
          await review.screenshot({
            path: join(output, `${sample.name}-${side}-${width}.png`),
            scale: "css",
            animations: "disabled",
          });
        }
      }
      if (sample.name === "long") {
        await frame.getByText("End of observation.", { exact: true }).scrollIntoViewIfNeeded();
        await review.screenshot({
          path: join(output, "long-end-400.png"),
          scale: "css",
          animations: "disabled",
        });
      }
      console.log(`Packaged review content passed: ${sample.name}`);
    } finally {
      await app.close();
    }
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
}
console.log("Review content captures:", output);
