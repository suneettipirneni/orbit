import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { fixture, grade } from "./fixture.ts";

test(
  "standalone browser grades and undoes offline, reconciles after reload and holds live answers",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 45000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    const server = await startRelay();
    config.url = server.url;
    await server.close();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const peer = connect(phone);
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Browser",
    });
    const api = await listen(engine.call, false);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(async () => {
      await browser.close();
      engine.close();
      await engine.closed;
      await api.close();
    });
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors: string[] = [];
    const commands: string[] = [];
    const proof = process.env.ORBIT_REVIEW_PROOF;
    page.on("console", (message) => {
      if (proof && ["error", "warning"].includes(message.type()))
        console.log(message.type(), message.text().slice(0, 175));
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      if (response.status() < 400) return;
      const command = response.url().endsWith("/api")
        ? response.request().postDataJSON().command
        : new URL(response.url()).pathname;
      if (!["orbitSyncStep", "orbitMediaStep"].includes(command))
        errors.push(command + " " + response.status());
    });
    page.on("request", (request) => {
      if (request.url().endsWith("/api")) commands.push(request.postDataJSON().command);
    });
    page.setDefaultTimeout(6000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const frame = page.frameLocator('main:not([inert]) iframe[title="Study card"]');
    const text = (name: string) => frame.getByText(name, { exact: true });
    await page.goto(api.url);
    assert.equal(new URL(page.url()).origin, new URL(api.url).origin);
    assert.match(await page.title(), /Orbit/);
    try {
      // Two tabs can read the same library, but only the latest explicit
      // start owns the collection scheduler.
      const other = await context.newPage();
      other.setDefaultTimeout(6000);
      await other.goto(api.url);
      await other.getByRole("button", { name: "Start studying Default" }).click();
      await other.getByRole("button", { name: "Show answer" }).click();
      await other.getByRole("button", { name: "Easy", exact: true }).waitFor();
      await button("Start studying Default").click();
      await text("Closest star to Earth?").waitFor();
      await button("Show answer").click();
      await text("The Sun").waitFor();
      await button("Easy").waitFor();
      await other.getByRole("button", { name: "Easy", exact: true }).click();
      await other.getByRole("button", { name: "Back to library" }).click();
      await other.close();
      assert.equal((await engine.call("library", {})).reviewed, 0);
      assert.match(await page.title(), /Study/);
      assert.equal(
        await frame.locator("html").evaluate((el) => getComputedStyle(el).colorScheme),
        "dark",
      );
      if (proof) {
        console.log(
          "Reviewer",
          new URL(page.url()).origin,
          await page.title(),
          page.viewportSize(),
        );
        await page.screenshot({ path: join(proof, "web-review.png") });
      }
      commands.length = 0;
      await button("Easy").click();
      await text("Largest planet?").waitFor();
      // Grading should return both faces of the next card in one call.
      assert.deepEqual(
        commands.filter((c) =>
          ["gradeStudyCard", "studyQueue", "previewFace", "templateFrame"].includes(c),
        ),
        ["gradeStudyCard"],
      );
      await button("End session").click();
      await page.getByRole("heading", { name: "Session ended" }).waitFor();
      await button("Undo last rating").click();
      await text("Closest star to Earth?").waitFor();
      await button("Show answer").click();
      // Let the host finish the grade, then drop its actual HTTP reply.
      // The browser must advance from the receipt without a second POST
      // to gradeStudyCard, even though the cloud relay is still offline.
      let lost = false;
      await page.route("**/api", async (route) => {
        if (route.request().postDataJSON().command !== "gradeStudyCard" || lost)
          return route.continue();
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        lost = true;
        await route.abort("connectionreset");
      });
      commands.length = 0;
      await button("Easy").click();
      await text("Largest planet?").waitFor();
      assert(lost);
      assert.deepEqual(
        commands.filter((command) => ["gradeStudyCard", "studyGradeResult"].includes(command)),
        ["gradeStudyCard", "studyGradeResult"],
      );
      await page.unroute("**/api");
      await button("End session").click();
      await button("Resume study").click();
      await text("Largest planet?").waitFor();
      await button("End session").click();
      await button("Back to library").click();
      const totals = page.getByRole("region", { name: "Today's collection totals" });
      const reviewed = totals.locator("article").filter({ hasText: "Reviewed" });
      await reviewed.getByText("1", { exact: true }).waitFor();
      assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 3);
      await page.evaluate(() => localStorage.setItem("orbit-appearance", "light"));
      await page.reload();
      await reviewed.getByText("1", { exact: true }).waitFor();
      // Resize between visits so Chromium doesn't interrupt the library's
      // initial view transition during its first paint.
      await page.goto("about:blank");
      await page.setViewportSize({ width: 375, height: 750 });
      // Force a background tab to be the only one receiving remote changes.
      // The active review must still retire its stale grade controls.
      await page.route("**/api", (route) =>
        route.request().postDataJSON().command === "orbitSyncStep"
          ? route.fulfill({ json: null })
          : route.continue(),
      );
      await page.goto(api.url);
      await button("Start studying Default").waitFor();
      assert(
        await page.locator(".session-card").evaluate((el) => el.scrollWidth <= el.clientWidth),
      );
      if (proof) await page.screenshot({ path: join(proof, "narrow-library.png") });
      await page.locator(".queue button[aria-label=Default]").first().click();
      await button("Study deck").click();
      await text("Largest planet?").waitFor();
      await button("Show answer").click();
      await text("Jupiter").waitFor();
      let answer = await text("Jupiter").elementHandle();
      assert.equal(
        await frame.locator("html").evaluate((el) => getComputedStyle(el).colorScheme),
        "light",
      );
      await button("Easy").waitFor();
      assert(await page.locator(".study-review").evaluate((el) => el.scrollWidth <= innerWidth));
      if (proof) await page.screenshot({ path: join(proof, "narrow-grade.png") });
      await startRelay(Number(new URL(config.url).port));
      const background = await context.newPage();
      background.setDefaultTimeout(6000);
      await background.goto(api.url);
      await page.bringToFront();
      async function catchUp() {
        const deadline = Date.now() + 8000;
        while ((await engine.call("orbitLocalStatus", {}))?.pending) {
          assert(Date.now() < deadline, "web outbox did not drain");
          await delay(50);
        }
        await peer.step(false, AbortSignal.timeout(5000));
      }
      await catchUp();
      assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
      assert(await answer?.evaluate((el) => el.isConnected));
      // Only the background tab receives sync pages. Its first update
      // changes the library without invalidating the foreground answer.
      commands.length = 0;
      const applied = background.waitForResponse(async (r) => {
        if (!r.url().endsWith("/api") || r.request().postDataJSON().command !== "orbitSyncStep")
          return false;
        const step = await r.json();
        return step?.changed && step.reviewChanged === false;
      });
      const [[nid]] = peer.db.query("SELECT id FROM notes WHERE flds LIKE 'Earth%'");
      const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid });
      note.fields[1] = "The Moon (Luna)";
      peer.db.invoke("UpdateNotes", { notes: [note] });
      await peer.step(false, AbortSignal.timeout(5000));
      await applied;

      // A background tab receives a new scheduling policy while this one
      // is showing an answer. The same card now needs a fresh grade ticket.
      setConfig(peer.db, "collapseTime", 420, true);
      await peer.step(false, AbortSignal.timeout(5000));
      await button("Show updated card").waitFor();
      assert.equal(commands.filter((name) => name === "studyQueue").length, 1);
      assert(await answer?.evaluate((el) => el.isConnected));
      assert.equal(await button("Easy").count(), 0);
      await button("Show updated card").click();
      await text("Largest planet?").waitFor();
      await button("Show answer").click();
      await text("Jupiter").waitFor();
      answer = await text("Jupiter").elementHandle();
      await button("Easy").waitFor();
      grade(peer.db, "easy");
      await peer.step(false, AbortSignal.timeout(5000));
      await button("Continue review").waitFor();
      assert(await answer?.evaluate((el) => el.isConnected));
      assert.equal(await button("Easy").count(), 0);
      if (proof) await page.screenshot({ path: join(proof, "narrow-update.png") });
      await button("Continue review").click();
      await text("Earth’s natural satellite?").waitFor();
      await button("Show answer").focus();
      await page.keyboard.press("Space");
      await text("The Moon (Luna)").waitFor();
      await button("Easy").waitFor();
      await page.keyboard.press("4");
      await page.getByRole("heading", { name: "Session complete" }).waitFor();
      if (proof) await page.screenshot({ path: join(proof, "narrow-summary.png") });
      assert.equal((await engine.call("library", {})).reviewed, 3);
      await background
        .getByRole("region", { name: "Today's collection totals" })
        .locator("article")
        .filter({ hasText: "Reviewed" })
        .getByText("3", { exact: true })
        .waitFor();
      await catchUp();
      assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4], [4], [4]]);
      await button("Browse cards rated Easy").click();
      await page.getByText("1 matching card", { exact: true }).waitFor();
      assert.deepEqual(errors, []);
    } catch (error) {
      console.error(
        errors,
        commands.slice(-18),
        (await page.locator("body").innerText()).slice(-500),
      );
      throw error;
    }
  },
);
