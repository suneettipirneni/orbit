import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki.js/node";
import { root } from "@orbit/collection";

const profile = await mkdtemp(join(tmpdir(), "orbit-review-motion-"));
try {
  const collection = await openAnkiCollection(join(profile, "User 1", "collection.anki2"), {
    create: true,
  });
  try {
    const types = await collection.noteTypes();
    await collection.addNote({
      deckId: 1,
      noteTypeId: types.find((type) => type.name === "Basic")!.id,
      fields: {
        Front: "Where is the tallest volcano in the solar system?",
        Back: "Olympus Mons, a shield volcano on Mars, is the tallest known volcano in the solar system.",
      },
    });
    const type = types.find((type) => type.name === "Cloze")!;
    for (const text of [
      "The largest moon of Jupiter is {{c1::Ganymede}}.",
      "{{c1::Europa::Moon}} has a {{c1::saltwater}} ocean.",
      "The red planet is {{c1::Mars}}.",
    ]) {
      await collection.addNote({
        deckId: 1,
        noteTypeId: type.id,
        fields: { Text: text, "Back Extra": "" },
      });
    }
  } finally {
    await collection.close();
  }
  const app = await _electron.launch({
    executablePath:
      process.env.ORBIT_TEST_ELECTRON ??
      join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    args: process.env.ORBIT_TEST_ELECTRON ? [join(root, "apps/desktop")] : [],
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Default", exact: true }).click();
    const study = page.getByRole("button", { name: "Study deck", exact: true });
    const review = await waitForReviewer(app, true);
    await review.waitForURL((url) => url.pathname === "/study-review");
    await review.locator("iframe").waitFor({ state: "attached" });
    assert.equal(await (await app.browserWindow(review)).evaluate((w) => w.isVisible()), false);
    assert.equal(new URL(review.url()).searchParams.has("id"), false);
    assert.equal(await review.locator(".study-stage").count(), 0);
    const empty = await review.locator("iframe").elementHandle();
    await study.click();
    await review.waitForURL((url) => url.searchParams.has("id"));
    review.setDefaultTimeout(8000);
    const frame = review.frameLocator('iframe[title="Study card"]');
    const show = review.getByRole("button", { name: "Show answer", exact: true });
    const selected = review.locator(".study-grade[data-selected] button");
    await review.emulateMedia({ reducedMotion: "no-preference" });
    // Anki scrolls the divider into view. A temporarily undersized iframe
    // used to scroll even when the entire answer fit in the review window.
    const qa = frame.locator("#qa");
    await frame.locator(".orbit-question").waitFor();
    assert.ok(
      await empty!.evaluate((el) => el === document.querySelector('iframe[title="Study card"]')),
    );
    assert.equal(await review.locator("iframe").count(), 1);
    const height = await qa.evaluate((el) => {
      const check = () => {
        if (scrollY || scrollX || document.documentElement.scrollHeight > innerHeight)
          el.dataset.overflow = "true";
        requestAnimationFrame(check);
      };
      check();
      return el.clientHeight;
    });
    const reads: string[] = [];
    review.on("request", (req) => {
      if (req.url().endsWith("/api")) reads.push(req.postDataJSON().command);
    });
    assert.equal(await frame.locator(".orbit-answer").count(), 0);
    await show.click();
    await frame.locator(".orbit-answer").waitFor();
    assert.ok(!reads.includes("templateFrame") && !reads.includes("previewFace"), reads.join(", "));
    await qa.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
    );
    assert.ok((await qa.evaluate((el) => el.clientHeight)) > height);
    assert.equal(await qa.getAttribute("data-overflow"), null);
    // Grading an already visible answer must never snapshot the outgoing
    // card. Only a Suspense fallback may transition to the loaded card.
    await review.evaluate(() => {
      const start = document.startViewTransition.bind(document);
      document.startViewTransition = (options) => {
        if (document.querySelector('.study-stage[data-rendered="answer"]'))
          performance.mark("test:outgoing-card");
        return start(options);
      };
    });
    const reserved = await review.locator("iframe:not([title])").elementHandle();
    assert.equal(await review.locator('iframe[title="Study card"]').count(), 1);
    await review.evaluate(() => {
      document.addEventListener("animationend", (event) => {
        if (event.animationName === "study-grade-fill") performance.mark("test:rating-filled");
      });
    });
    await review.keyboard.press("3");
    await frame.getByRole("img", { name: "Blank" }).waitFor();
    assert.equal(
      await review.evaluate(() => performance.getEntriesByName("test:outgoing-card").length),
      0,
    );
    assert.ok(
      await reserved!.evaluate((el) => el === document.querySelector('iframe[title="Study card"]')),
    );
    assert.equal(reads.filter((name) => name === "gradeStudyCard").length, 1);
    assert.equal(
      await review.evaluate(() => performance.getEntriesByName("test:rating-filled").length),
      1,
      "A fast successful grade must finish its button animation before the next question",
    );
    // The owner chose the cloze card after grading. The presenter must
    // receive its queue entry and face without renderer round trips.
    for (const command of ["studyQueue", "templateFrame", "previewFace"])
      assert.ok(!reads.includes(command), reads.join(", "));

    await show.click();
    await frame.getByText("Ganymede", { exact: true }).waitFor();
    assert.match(
      await frame.locator(".cloze").evaluate((el) => getComputedStyle(el).animationName),
      /study-fill/,
    );

    // Hold one grade in flight, then reject it so the same card can be retried.
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let submissions = 0;
    await review.route("**/api", async (route) => {
      if (route.request().postDataJSON().command !== "gradeStudyCard") return route.continue();
      submissions++;
      await pending;
      await route.fulfill({ status: 500, json: { error: "Grade unavailable" } });
    });
    try {
      await review.getByRole("button", { name: "Hard", exact: true }).click();
      await selected.waitFor();
      await review.keyboard.press("4");
      assert.equal(await selected.getAttribute("aria-label"), "Hard");
      assert.equal(
        await selected.evaluate((el) => getComputedStyle(el, "::before").animationName),
        "study-grade-fill",
      );
      assert.ok(await selected.isDisabled());
      assert.equal(
        await review
          .getByRole("button", { name: "Again", exact: true })
          .evaluate((el) => getComputedStyle(el).opacity),
        "1",
      );
    } finally {
      release();
    }
    await review.getByText("Grade unavailable").waitFor();
    await selected.waitFor({ state: "detached" });
    assert.equal(submissions, 1);
    await review.unroute("**/api");

    await review.keyboard.press("3");
    await frame.getByText("Moon", { exact: true }).waitFor();
    const stage = review.locator('.study-stage[data-rendered="question"] iframe');
    assert.equal(await stage.evaluate((el) => getComputedStyle(el).animationName), "study-deal");
    await review.emulateMedia({ reducedMotion: "reduce" });
    await show.click();
    await frame.getByText("Europa", { exact: true }).waitFor();
    assert.deepEqual(await frame.locator(".cloze").allInnerTexts(), ["Europa", "saltwater"]);
    assert.equal(
      await frame
        .locator(".cloze")
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    await review.keyboard.press("Space");
    await frame.getByText(/The red planet is/).waitFor();
    assert.equal(await stage.evaluate((el) => getComputedStyle(el).animationName), "none");
    assert.equal(await review.locator("iframe").count(), 1);
    // A slow first face must still reveal the window skeleton and recover
    // without issuing another queue or face request.
    reads.length = 0;
    let releaseFace!: () => void;
    const faceGate = new Promise<void>((resolve) => (releaseFace = resolve));
    await review.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "previewFace") await faceGate;
      await route.continue();
    });
    try {
      await review.reload();
      await review.getByRole("status", { name: "Loading card" }).waitFor();
    } finally {
      releaseFace();
    }
    await frame.getByText(/The red planet is/).waitFor();
    await review.locator('.study-stage[data-rendered="question"]').waitFor();
    for (const command of ["studyQueue", "templateFrame", "previewFace"])
      assert.equal(reads.filter((name) => name === command).length, 1, reads.join(", "));
    console.log("Review fallback, motion, grade feedback, retry and reduced motion verified.");
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
