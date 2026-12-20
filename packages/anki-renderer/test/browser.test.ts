import { silentWav } from "./fixtures/silence.ts";
import { schedulingProgram } from "../src/scheduling/program.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";
import { verifyPreviewAutoplay } from "./preview-autoplay.ts";
import { openAnkiCollection, startCardFrameServer, type RenderedFace } from "../src/node/index.ts";

test("React frame runs real Anki reviewer HTML, MathJax, media, typed answers, hints and image occlusion", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-card-browser-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const col = await openAnkiCollection(join(dir, "collection.anki2"), { create: true });
  t.after(() => col.close());
  const web = await createServer({
    configFile: false,
    root: fileURLToPath(new URL("../", import.meta.url)),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
    esbuild: { jsx: "automatic" },
  });
  t.after(() => web.close());
  await web.listen();
  const address = web.httpServer!.address();
  assert(address && typeof address !== "string");
  const parentOrigin = "http://127.0.0.1:" + address.port;
  const server = await startCardFrameServer({ ...col, parentOrigin });
  t.after(() => server.close());
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ORBIT_TEST_CHROME || undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(parentOrigin + "/test/fixture.html");
  await page.waitForFunction(() => "show" in window);
  const frame = page.frameLocator('iframe[title="Flashcard"]');
  async function show(face: RenderedFace, nativeAudio = true, review = false) {
    await page.evaluate(
      ({ face, url, nativeAudio, review }) =>
        (
          window as unknown as { show(f: RenderedFace, u: string, n: boolean, r: boolean): void }
        ).show(face, url, nativeAudio, review),
      { face, url: server.frameUrl, nativeAudio, review },
    );
  }

  const image = await col.writeMedia(
    "star 逃.svg",
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="100"><rect width="240" height="100" fill="#456"/></svg>',
    ),
  );
  await col.writeMedia(
    "_card.js",
    Buffer.from("document.querySelector('#loaded').textContent = 'custom script ran'"),
  );
  const models = await col.noteTypes();
  const id = (n: string) => models.find((x) => x.name === n)!.id;
  const custom = await col.createNoteType({
    name: "Vocabulary",
    kind: "standard",
    fields: ["Front", "Back", "Hint"],
    css: ".card{font-size:18px}.word{color:rgb(4,78,120)}",
    templates: [
      {
        name: "Recall",
        question:
          '<div class="word">{{Front}}</div>{{hint:Hint}}<p id="loaded"></p><script src="_card.js"></script>',
        answer: "{{FrontSide}}<hr id=answer><div class=answer>{{Back}}</div>",
      },
    ],
  });
  const note = await col.addNote({
    noteTypeId: custom,
    deckId: 1,
    fields: {
      Front: `An orbit \\(x^2\\) [sound:orbit.ogg]<img src="${image}">`,
      Back: "Ellipse",
      Hint: "Two foci",
    },
  });
  const scheduling = {
    turn: "browser-test-turn",
    program: schedulingProgram(
      'customData.good.content = document.getElementById("qa").textContent; customData.good.runs = (window.schedulingRuns = (window.schedulingRuns || 0) + 1);',
      { current: {}, again: {}, hard: {}, good: {}, easy: {} },
      {},
      "{}",
    ),
  };
  const storageFace = await col.renderCard(note.cardIds[0], "question");
  await show({ ...storageFace, html: '<div id="edge-check">Short</div>' }, true, true);
  const probe = frame.locator("#edge-check");
  await probe.waitFor();
  const edges = (height: number, scroll: number) =>
    probe.evaluate(
      async (el, [height, scroll]) => {
        el.style.height = height + "px";
        window.scrollTo(0, scroll);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return ["--orbit-fade-top", "--orbit-fade-bottom"].map((property) =>
          parseFloat(getComputedStyle(document.body).getPropertyValue(property)),
        );
      },
      [height, scroll],
    );
  assert.deepEqual(await edges(50, 0), [0, 0]);
  assert.deepEqual(await edges(1800, 0), [0, 40]);
  assert.deepEqual(await edges(1800, 600), [40, 40]);
  assert.deepEqual(await edges(1800, 2000), [40, 0]);
  assert.deepEqual(await edges(50, 0), [0, 0]);
  const slider = `<div class="slidecontainer"><input type="range" id="myRange"></div>
    <script>var slider = document.getElementById("myRange");
    slider.oninput = () => document.querySelector('.card');</script>`;
  await show(
    {
      ...storageFace,
      html:
        slider +
        `<div id="order"></div><script>
      localStorage.setItem("order", [2,1]);
      document.querySelector("#order").textContent = localStorage.getItem("order");
    </script>`,
    },
    true,
    true,
  );
  await frame.getByText("2,1", { exact: true }).waitFor();
  const caption = frame.locator("[data-slider-card] .orbit-side-label");
  await caption.waitFor();
  assert.equal(await caption.textContent(), "Question");
  assert.equal(await frame.locator("#myRange").isVisible(), false);
  await show(
    {
      ...storageFace,
      side: "answer",
      html:
        slider +
        `<div id="solution"></div><script>
      document.querySelector("#solution").textContent = "Answer " + localStorage.getItem("order");
    </script>`,
    },
    true,
    true,
  );
  await frame.getByText("Answer 2,1").waitFor();
  assert.equal(await caption.textContent(), "Answer");
  await show({
    ...storageFace,
    cardId: storageFace.cardId + 1,
    html: `<div id="next"></div><script>
      document.querySelector("#next").textContent = "Next " + localStorage.getItem("order");
    </script>`,
  });
  await frame.getByText("Next null").waitFor();
  const schedulingFace = await col.renderCard(note.cardIds[0], "question");
  await page.evaluate(
    ({ face, url, scheduling }) => {
      (window as unknown as { show: (...args: unknown[]) => void }).show(
        face,
        url,
        true,
        true,
        scheduling,
      );
    },
    { face: schedulingFace, url: server.frameUrl, scheduling },
  );
  await page.waitForFunction(() => !!document.body.dataset.schedulingResult);
  const scheduled = JSON.parse(
    (await page.locator("body").getAttribute("data-scheduling-result")) || "{}",
  );
  const customData = JSON.parse(scheduled.good.customData);
  assert.match(customData.content, /An orbit/);
  assert.equal(customData.runs, 1);
  await page.evaluate(
    ({ face, url, scheduling }) => {
      delete document.body.dataset.schedulingResult;
      (window as unknown as { show: (...args: unknown[]) => void }).show(
        face,
        url,
        true,
        true,
        scheduling,
      );
    },
    { face: schedulingFace, url: server.frameUrl, scheduling },
  );
  await page.waitForFunction(() => !!document.body.dataset.schedulingResult);
  assert.equal(
    JSON.parse(
      JSON.parse((await page.locator("body").getAttribute("data-scheduling-result")) || "{}").good
        .customData,
    ).runs,
    1,
  );
  await show(await col.renderCard(note.cardIds[0], "question"));
  const qa = frame.locator("#qa");
  await qa.getByText("custom script ran").waitFor();
  assert.equal(
    await qa.locator(".word").evaluate((el) => getComputedStyle(el).color),
    "rgb(4, 78, 120)",
  );
  await frame.locator("mjx-container").waitFor();
  assert.equal(
    await qa.locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth),
    240,
  );
  await qa.locator("a.hint").click();
  await qa.getByText("Two foci").waitFor();
  await page.evaluate(() => {
    document.body.dataset.playbackStates = "";
  });
  await qa.locator(".replay-button").click();
  await page.waitForFunction(() => !!document.body.dataset.play);
  assert.deepEqual(JSON.parse((await page.locator("body").getAttribute("data-play")) || "null"), {
    tag: { kind: "file", filename: "orbit.ogg" },
    side: "question",
  });
  // Inspect the live sandbox's boundary without executing any deck-provided host commands.
  assert.equal(await qa.evaluate(() => window.origin), "null");
  await show(await col.renderCard(note.cardIds[0], "answer"));
  await qa.getByText("Ellipse", { exact: true }).waitFor();
  const typed = await col.addNote({
    noteTypeId: id("Basic (type in the answer)"),
    deckId: 1,
    fields: { Front: "Capital of Italy?", Back: "Rome" },
  });
  await show(await col.renderCard(typed.cardIds[0], "question"));
  await frame.locator("#typeans").fill("Rope");
  await page.evaluate(() => (window as unknown as { reveal(): void }).reveal());
  await page.waitForFunction(() => document.body.dataset.typed === "Rope");
  await show(await col.renderCard(typed.cardIds[0], "answer", { typedAnswer: "Rope" }));
  assert.equal(await frame.locator(".typeBad").textContent(), "p");
  await frame.locator("body").press("3");
  await page.waitForFunction(() => document.body.dataset.rating === "3");

  const typingFace = await col.renderCard(typed.cardIds[0], "question");
  assert.equal(typingFace.stock?.kind, "basic");
  await show(typingFace, true, true);
  await qa.locator(".orbit-question input#typeans").fill("Roma");
  // Simulate the image arriving while the learner is typing. Keep the
  // actual input node and its selection, even when the request had failed.
  const field = await frame.locator("#typeans").elementHandle();
  await qa.evaluate((root) => {
    const image = document.createElement("img");
    image.id = "arriving";
    image.src = "review%20asset.svg";
    root.append(image);
  });
  const arriving = qa.locator("#arriving");
  await arriving.evaluate(async (img) => (img as HTMLImageElement).decode().catch(() => {}));
  assert.equal(await arriving.evaluate((el) => (el as HTMLImageElement).naturalWidth), 0);
  await col.writeMedia(
    "review asset.svg",
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="74" height="36"/>'),
  );
  await page.evaluate(() => {
    (window as unknown as { refreshMedia(names: string[]): void }).refreshMedia([
      "review asset.svg",
    ]);
  });
  await qa.locator('#arriving[src*="orbit-media"]').waitFor();
  await arriving.evaluate((img) => (img as HTMLImageElement).decode());
  assert.equal(await arriving.evaluate((el) => (el as HTMLImageElement).naturalWidth), 74);
  assert.equal(await field.inputValue(), "Roma");
  await show({ ...typingFace, html: typingFace.html.replace("Italy?", "Italia?") }, true, true);
  await qa.getByText("Capital of Italia?").waitFor();
  assert.equal(await frame.locator("#typeans").inputValue(), "Roma");
  await frame.locator("#typeans").press("Enter");
  await page.waitForFunction(() => document.body.dataset.typed === "Roma");
  const cloze = await col.addNote({
    noteTypeId: id("Cloze"),
    deckId: 1,
    fields: { Text: "Earth orbits {{c1::the Sun}}.", "Back Extra": "One orbit per year 🌍" },
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await show(await col.renderCard(cloze.cardIds[0], "question"), true, true);
  await frame.getByRole("img", { name: "Blank" }).waitFor();
  assert.equal(await qa.locator(".orbit-side-label").innerText(), "Fill in the blank");
  await show(await col.renderCard(cloze.cardIds[0], "answer"), true, true);
  await qa.locator(".orbit-cloze-extra").getByText("One orbit per year 🌍").waitFor();
  assert.equal(await qa.locator(".cloze").innerText(), "the Sun");
  const fillAnimation = () =>
    qa.locator(".cloze").evaluate((el) => getComputedStyle(el).animationName);
  assert.equal(await fillAnimation(), "study-fill");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await fillAnimation(), "none");
  await page.emulateMedia({ reducedMotion: null });
  const math = await col.addNote({
    noteTypeId: id("Cloze"),
    deckId: 1,
    fields: {
      Text: "Current is {{c1::[latex]\\begin{math}\\frac{Q}{t}\\end{math}[/latex]}}.",
      "Back Extra": "[$]t &gt; 0[/$] [$$]Q = I \\times t[/$$]",
    },
  });
  await show(await col.renderCard(math.cardIds[0], "question"), true, true);
  await frame.getByRole("img", { name: "Blank" }).waitFor();
  assert.equal(await qa.locator("mjx-container").count(), 0);
  await show(await col.renderCard(math.cardIds[0], "answer"), true, true);
  await qa.locator(".cloze mjx-container mjx-mfrac").waitFor();
  await qa.locator('.orbit-cloze-extra mjx-container[display="true"]').waitFor();
  assert.equal(await qa.locator(".orbit-cloze-extra mjx-container").count(), 2);
  assert.equal(await qa.locator("img.latex, mjx-merror").count(), 0);
  assert.doesNotMatch(await qa.innerText(), /generation is disabled/);
  await show(await col.renderCard(note.cardIds[0], "question"), true, true);
  await qa.getByText("custom script ran").waitFor();
  assert.equal(await qa.locator(".orbit-face").count(), 0);

  const sampleTable = await col.addNote({
    deckId: 1,
    noteTypeId: id("Basic"),
    fields: {
      Front:
        '<table><caption>Passes</caption><thead><tr><th>Site</th><th>Count</th></tr></thead><tbody><tr><th scope="row">North</th><td>18</td></tr><tr><th scope="row">South</th><td>21</td></tr></tbody></table>',
      Back: '<table><tr><th colspan="2">Totals</th></tr><tr><td>18</td><td>21</td></tr></table>',
    },
  });
  await show(await col.renderCard(sampleTable.cardIds[0], "question"));
  const previewTable = qa.getByRole("region", { name: "Passes" });
  await previewTable.waitFor();
  assert.equal(await previewTable.locator(".orbit-number").count(), 3);
  assert.equal(await qa.locator(".orbit-face").count(), 0);
  await show(await col.renderCard(sampleTable.cardIds[0], "answer"), true, true);
  await qa.locator(".orbit-answer .orbit-table-scroll").waitFor();
  assert.equal(await qa.locator(".orbit-table-scroll").count(), 2);
  assert.equal(await qa.locator(".orbit-answer .orbit-number").count(), 0);

  const long = await col.addNote({
    deckId: 1,
    noteTypeId: id("Basic"),
    fields: {
      Front: "Read the observation",
      Back:
        "<p>" +
        "A long observation. ".repeat(160) +
        "</p><table><tr>" +
        "<td>Measurements</td>".repeat(18) +
        "</tr></table>",
    },
  });
  await page.setViewportSize({ width: 390, height: 700 });
  await show(await col.renderCard(long.cardIds[0], "answer"), true, true);
  const prose = qa.locator(".orbit-answer.orbit-prose");
  await prose.locator(".orbit-table-scroll").waitFor();
  const bounds = await prose.evaluate((el) => ({
    overflows: document.documentElement.scrollWidth > window.innerWidth,
    tall: document.documentElement.scrollHeight > window.innerHeight,
    border: getComputedStyle(el.closest(".orbit-face")!).borderTopWidth,
  }));
  assert.deepEqual(bounds, { overflows: false, tall: true, border: "0px" });
  await page.setViewportSize({ width: 1280, height: 800 });
  const io = await col.addNote({
    deckId: 1,
    noteTypeId: id("Image Occlusion"),
    fields: {
      Header: "Find the highlighted region",
      Image: `<img src="${image}">`,
      Occlusion: "{{c1::image-occlusion:rect:left=.1:top=.1:width=.4:height=.5:oi=1}}",
      "Back Extra": "Region one",
    },
  });
  const front = await col.renderCard(io.cardIds[0], "question");
  await show(front, true, true);
  const canvas = frame.locator("#image-occlusion-canvas");
  await canvas.waitFor();
  const maskPixel = () =>
    canvas.evaluate((el) => {
      const c = el as HTMLCanvasElement;
      return Array.from(
        c
          .getContext("2d")!
          .getImageData(Math.floor(c.width * 0.22), Math.floor(c.height * 0.3), 1, 1).data,
      );
    });
  let masked: number[] = [];
  for (let i = 0; i < 60; i++) {
    masked = await maskPixel();
    if (masked[3]) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert(masked[3] > 0, "stock IO draws a non-transparent mask");
  await show(await col.renderCard(io.cardIds[0], "answer"), true, true);
  await qa.getByText("Region one").waitFor();
  assert.notDeepEqual(await maskPixel(), masked, "the mask changes on reveal");

  const sound = await col.writeMedia("lecture sample.wav", silentWav(800));
  const basic = await col.addNote({
    deckId: 1,
    noteTypeId: id("Basic"),
    fields: { Front: `Listen [sound:${sound}]`, Back: "Finished" },
  });
  const soundFace = await col.renderCard(basic.cardIds[0], "question");
  await show({ ...soundFace, autoplay: false }, false, true);
  await qa.locator(".replay-button").click();
  const player = frame.locator("#orbit-playback audio");
  await player.evaluate(
    (el) =>
      new Promise<void>((resolve, reject) => {
        const audio = el as HTMLAudioElement;
        if (audio.ended) resolve();
        else {
          audio.addEventListener("ended", () => resolve(), { once: true });
          audio.addEventListener("error", () => reject(new Error("WAV failed to decode")), {
            once: true,
          });
        }
      }),
  );
  assert.equal(await player.evaluate((el) => (el as HTMLAudioElement).duration), 0.1);
  await page.waitForFunction(() => document.body.dataset.playbackStates === "10");
  await verifyPreviewAutoplay(page, soundFace, show);
});
