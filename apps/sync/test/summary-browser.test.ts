import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { openPage, answer, fixture } from "./fixture.ts";

// Grade through React while the upload is stalled. Force the peer to
// commit first at that exact millisecond, then observe the open summary.
for (const choice of ["unrelated", "keep", "restore"] as const) {
  const competing = choice !== "unrelated";
  test(
    "browser summary after an offline collision on " +
      (competing ? "the same card, then " + choice : "different cards"),
    { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
    async (t) => {
      const { chromium } = await import("playwright-core");
      const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
      config.url = (await startRelay()).url;
      writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
      const peer = connect(phone);
      const databasePath = join(mac, "collection.anki2");
      const engine = startWorkspaceEngine({ databasePath, profile: "Browser" });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const api = await listen(async (command, input) => {
        if (command === "orbitSyncStep") await gate;
        return engine.call(command, input);
      }, false);
      cleanup.push(async () => {
        release();
        engine.close();
        await engine.closed;
        await api.close();
      });
      const browser = await chromium.launch({ channel: "chrome", headless: true });
      cleanup.push(() => browser.close());
      const page = await openPage(cleanup, browser, {
        reducedMotion: "reduce",
        viewport: competing ? { width: 375, height: 750 } : { width: 1100, height: 740 },
      });
      page.setDefaultTimeout(8000);
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      await page.goto(api.url);
      await button("Start studying Default").click();
      await revealStudyAnswer(page);
      await button("Easy").click();
      await activeStudyFrame(page).getByText("Largest planet?").waitFor();
      if (competing) {
        await button("More").click();
        await page.getByRole("menuitem", { name: "End session" }).click();
      } else await button("End session").click();
      await button("Undo last rating").waitFor();
      assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 1);

      // A single pending save matters here even before the usual library
      // notice. Leave the summary open through the relay decision.
      const waiting = page.getByText(
        "Changes saved here. Let sync finish before switching devices.",
      );
      await waiting.waitFor();
      using db = new DatabaseSync(databasePath, { readOnly: true });
      const local = db.prepare("SELECT id, cid, time FROM revlog").get()!;
      const [[other]] = peer.db.query("SELECT id FROM cards WHERE id<>? ORDER BY id LIMIT 1", [
        Number(local.cid),
      ]);
      const cid = competing ? Number(local.cid) : other;
      answer(
        peer.db,
        cid,
        choice === "restore" ? "GOOD" : "EASY",
        Number(local.id),
        Number(local.time),
      );
      await peer.step(false, AbortSignal.timeout(5000));
      const updated = page.waitForResponse(
        (r) => r.url().endsWith("/api") && r.request().postDataJSON().command === "reviewSummary",
      );
      release();
      const summary = await (await updated).json();
      await waiting.waitFor({ state: "detached" });
      assert.equal(summary.uniqueCards, competing ? 0 : 1);
      assert.equal(summary.canUndo, !competing);
      if (competing) {
        assert.equal(summary.retainedAnswers, 1);
        await page.getByText("1 answer saved for comparison in Orbit Sync.").waitFor();
        assert.equal(await page.getByText("No cards graded").count(), 0);
        assert.equal(await button("Undo last rating").count(), 0);
        assert.equal((await engine.call("orbitLocalStatus", {}))?.conflicts, 1);
        assert(
          await page.locator(".study-complete").evaluate((el) => el.scrollWidth <= innerWidth),
        );
        if (process.env.ORBIT_REVIEW_PROOF)
          await page.screenshot({
            path: join(process.env.ORBIT_REVIEW_PROOF, "retained-grade.png"),
          });
        // A remote decision changes the live summary without a reload.
        // Only the original rating can be credited to this session.
        await peer.step(false, AbortSignal.timeout(5000));
        const [item] = peer.inspect(null).entries;
        peer.resolve({ ...item, choice });
        await peer.step(false, AbortSignal.timeout(5000));
        if (choice === "restore") {
          await page
            .locator(".session-totals div")
            .filter({ hasText: "Answers" })
            .getByText("1", { exact: true })
            .waitFor();
          assert.equal(
            await page.getByText("1 answer saved for comparison in Orbit Sync.").count(),
            0,
          );
          assert(await button("Undo last rating").isDisabled());
          assert.equal(db.prepare("SELECT ease FROM revlog").get()?.ease, 4);
        } else {
          await page.getByText("No cards graded").waitFor();
          assert.equal(await button("Undo last rating").count(), 0);
        }
      } else {
        await button("Undo last rating").click();
        await activeStudyFrame(page).getByText("Closest star to Earth?").waitFor();
      }
      assert.deepEqual(
        db
          .prepare("SELECT cid FROM revlog")
          .all()
          .map((r) => r.cid),
        [cid],
      );
    },
  );
}
