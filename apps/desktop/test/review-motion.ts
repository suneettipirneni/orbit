import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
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
    executablePath: join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Default", exact: true }).click();
    const [review] = await Promise.all([
      app.waitForEvent("window"),
      page.getByRole("button", { name: "Study deck", exact: true }).click(),
    ]);
    review.setDefaultTimeout(8000);
    const frame = review.frameLocator('iframe[title="Study card"]');
    const show = review.getByRole("button", { name: "Show answer", exact: true });
    const selected = review.locator(".study-grade[data-selected] button");
    await review.emulateMedia({ reducedMotion: "no-preference" });
    // Anki scrolls the divider into view. A temporarily undersized iframe
    // used to scroll even when the entire answer fit in the review window.
    const qa = frame.locator("#qa");
    await frame.locator(".orbit-question").waitFor();
    // Keep the network response pending so the transitional state is observable
    // even on a fast local collection.
    async function holdFace(action: () => Promise<void>, check: () => Promise<void>) {
      let resume!: () => void;
      const gate = new Promise<void>((resolve) => {
        resume = resolve;
      });
      await review.route("**/api", async (route) => {
        if (route.request().postDataJSON().command === "previewFace") await gate;
        await route.continue();
      });
      try {
        const loading = review.waitForRequest(
          (req) => req.url().endsWith("/api") && req.postDataJSON().command === "previewFace",
        );
        await action();
        await loading;
        await check();
      } finally {
        resume();
        await review.unrouteAll({ behavior: "wait" });
      }
    }
    const height = await qa.evaluate((el) => {
      const check = () => {
        if (scrollY || scrollX || document.documentElement.scrollHeight > innerHeight)
          el.dataset.overflow = "true";
        requestAnimationFrame(check);
      };
      check();
      return el.clientHeight;
    });
    await holdFace(
      () => show.click(),
      async () => {
        assert.ok(await show.isDisabled());
        assert.equal(await show.evaluate((el) => getComputedStyle(el).opacity), "1");
      },
    );
    await frame.locator(".orbit-answer").waitFor();
    await qa.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
    );
    assert.ok((await qa.evaluate((el) => el.clientHeight)) > height);
    assert.equal(await qa.getAttribute("data-overflow"), null);
    await holdFace(
      () => review.keyboard.press("3"),
      async () => {
        // Sample beyond the old 210 ms fade, before the new iframe can paint.
        await review.waitForTimeout(300);
        assert.ok(
          await review.evaluate(() => document.documentElement.matches(":active-view-transition")),
        );
        assert.equal(
          await review.evaluate(
            () =>
              getComputedStyle(document.documentElement, "::view-transition-old(study-card)")
                .opacity,
          ),
          "1",
        );
      },
    );
    await frame.getByRole("img", { name: "Blank" }).waitFor();
    await review.waitForFunction(
      () => !document.documentElement.matches(":active-view-transition"),
    );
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
    const stage = review.locator('.study-stage[data-rendered="question"]');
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
    console.log("Review motion, grade feedback, retry and reduced motion verified.");
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
