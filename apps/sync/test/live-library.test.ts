import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { openPage, fixture, grade } from "./fixture.ts";

// Force a slow local read, independently of network delivery. If the
// second edit lands while the first read is returning, React must keep
// showing the last good snapshot until a read covers both changes.
//
//   remote owner     rename -------- grade
//   local SQLite     rename -------- grade
//   library read        [renamed, 0 ........] [renamed, 1 ......]
//   React            [original, 0 ..............................] [renamed, 1]
function gate() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { release, ready };
}

test(
  "live library skips a stale read without hiding the current deck or losing a peer grade",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { mac, phone, config, connect, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const peer = connect(phone);
    const reader = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Reader",
    });
    const captured = gate(),
      slow = gate(),
      fresh = gate();
    let libraryReads = 0;
    const api = await listen(async (command, input) => {
      const result = await reader.call(command, input);
      if (command === "library") {
        libraryReads++;
        if (libraryReads === 2) {
          captured.release();
          await slow.ready;
        }
        if (libraryReads === 3) await fresh.ready;
      }
      return result;
    }, false);
    cleanup.push(async () => {
      reader.close();
      await reader.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    cleanup.push(() => {
      slow.release();
      fresh.release();
    });
    const page = await openPage(cleanup, browser, { viewport: { width: 1500, height: 950 } });
    page.setDefaultTimeout(6000);
    let reports = 0;
    page.on("request", (req) => {
      if (req.url().endsWith("/api") && req.postDataJSON().command === "statistics") reports++;
    });
    const poll = () =>
      page.waitForRequest(
        (req) =>
          req.url().endsWith("/api") &&
          req.postDataJSON().command === "orbitSyncStep" &&
          req.postDataJSON().input.wait,
      );
    const initialPoll = poll();
    await page.goto(api.url);
    await initialPoll;
    const title = page.locator(".queue #deck-1").first();
    const total = page.locator(".metric-today article:nth-child(2) strong");
    await title.waitFor();
    await total.waitFor();
    const expectOriginal = async () => {
      assert(await title.isVisible());
      assert.equal(await title.innerText(), "Default");
      assert.equal(await total.innerText(), "0");
    };
    await expectOriginal();
    // The next idle poll proves the shared session has processed this
    // page and invoked all its refresh listeners. No focus or manual
    // refresh event is sent by the test.
    async function publish(cursor: number) {
      const nextPoll = poll();
      await peer.step(false, AbortSignal.timeout(5000));
      await nextPoll;
      assert.equal((await reader.call("orbitLocalStatus", {}))?.cursor, cursor);
    }
    peer.db.invoke("RenameDeck", { deckId: 1, newName: "Astronomy" });
    await publish(1);
    await captured.ready;
    assert.equal(libraryReads, 2);
    await expectOriginal();
    grade(peer.db, "easy");
    await publish(2);
    assert.equal(libraryReads, 2);
    const replacement = page.waitForRequest(
      (req) => req.url().endsWith("/api") && req.postDataJSON().command === "library",
    );
    slow.release();
    await replacement;
    await expectOriginal();
    const history = page.waitForResponse(
      (res) => res.url().endsWith("/api") && res.request().postDataJSON().command === "statistics",
    );
    fresh.release();
    await history;
    await title.getByText("Astronomy", { exact: true }).waitFor();
    await total.filter({ hasText: /^1$/ }).waitFor();
    assert.equal(libraryReads, 3);

    peer.db.invoke("RenameDeck", { deckId: 1, newName: "Planets" });
    await publish(3);
    await title.getByText("Planets", { exact: true }).waitFor();
    assert.equal(await total.innerText(), "1");
    assert.equal(libraryReads, 4);
    assert.equal(reports, 2);
  },
);
