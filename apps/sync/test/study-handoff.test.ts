import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { openPage, fixture, grade } from "./fixture.ts";

// Only one person is studying. The phone has already closed by the
// time the browser starts, so no live connection to it can help.
//
//   phone    edit + grade ---> relay stores both ---> close
//   laptop                                             open cached library
//                                                        | first pull fails
//                                                      visible again
//                                                        | pull from cursor 0
//                                                      next unstudied card
test(
  "returning to a disconnected workspace picks up the closed phone's last review",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { mac, phone, config, connect, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    const author = connect(phone);
    author.db.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
    const [[nid]] = author.db.query("SELECT id FROM notes WHERE flds LIKE 'Largest planet?%'");
    const next = author.db.invoke<{ fields: string[] }>("GetNote", { nid });
    next.fields[0] = "Which planet is the largest?";
    author.db.invoke("UpdateNotes", { notes: [next] });
    grade(author.db, "easy");
    await author.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(author.status(), { cursor: 3, pending: 0, conflicts: 0 });
    author.db.close();

    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const reader = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Handoff",
    });
    const api = await listen(reader.call, false);
    cleanup.push(async () => {
      reader.close();
      await reader.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, {
      reducedMotion: "reduce",
      viewport: { width: 1500, height: 950 },
    });
    page.setDefaultTimeout(5000);
    const requests: boolean[] = [];
    let failPull!: () => void;
    const hold = new Promise<void>((resolve) => {
      failPull = resolve;
    });
    cleanup.push(failPull);
    await page.route("**/api", async (route) => {
      const { command, input } = route.request().postDataJSON();
      if (command === "orbitSyncStep") {
        requests.push(input.wait);
        if (requests.length === 1) {
          await hold;
          return route.fulfill({ status: 503, json: { error: "Network unavailable" } });
        }
      }
      return route.continue();
    });
    await page.clock.install();
    const first = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api") && request.postDataJSON().command === "orbitSyncStep",
    );
    await page.goto(api.url);
    await first;
    const title = page.locator(".queue #deck-1").first();
    const reviewed = page.locator(".metric-today article:nth-child(2) strong");
    await title.waitFor();
    await reviewed.waitFor();
    assert.equal(await title.innerText(), "Default");
    assert.equal(await reviewed.innerText(), "0");

    // Freeze time before releasing the failure. The earliest timed retry
    // is 750 ms away. Advance only enough to run a zero-delay wake, so a
    // test on a slow machine cannot accidentally pass via ordinary retry.
    await page.clock.pauseAt(new Date(Date.now() + 2000));
    const failure = page.waitForResponse((response) => response.status() === 503);
    failPull();
    await (await failure).finished();
    const visible = () =>
      page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.clock.runFor(20);
    assert.deepEqual(requests, [false]);
    await visible();
    const caughtUp = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api") &&
        response.ok() &&
        response.request().postDataJSON().command === "orbitSyncStep",
    );
    await page.clock.runFor(20);
    await caughtUp;
    await page.clock.resume();
    await title.getByText("Astronomy", { exact: true }).waitFor();
    await reviewed.filter({ hasText: /^1$/ }).waitFor();
    assert.partialDeepStrictEqual(await reader.call("orbitLocalStatus", {}), {
      cursor: 3,
      pending: 0,
      conflicts: 0,
    });
    await page.getByRole("button", { name: "Start studying Astronomy" }).click();
    await activeStudyFrame(page).getByText(next.fields[0], { exact: true }).waitFor();
    await revealStudyAnswer(page);
    const saved = page.waitForResponse(
      async (response) =>
        response.url().endsWith("/api") &&
        response.ok() &&
        response.request().postDataJSON().command === "orbitSyncStep" &&
        (await response.json()).cursor === 4,
    );
    await page.getByRole("button", { name: "Easy", exact: true }).click();
    await saved;
    await page.close();

    // Open the phone again only after the browser has finished. One
    // ordinary pull should produce two grades on two different cards.
    const returning = connect(phone);
    await returning.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(returning.status(), { cursor: 4, pending: 0, conflicts: 0 });
    assert.deepEqual(
      returning.db.query("SELECT count(*),count(DISTINCT cid) FROM revlog WHERE ease=4"),
      [[2, 2]],
    );
  },
);
