import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { listen } from "../../api/src/server.ts";
import { openPage, fixture } from "./fixture.ts";

test(
  "React keeps the revealed face but finishes a remotely deleted deck without grading Default",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    const peer = connect(phone);
    const local = connect(mac);
    const { id } = libraryCommands(peer.db, "Study").createDeck({ name: "Stars" });
    // Move the exact question we will reveal. A due position is a
    // scheduling detail and cannot identify the card under test.
    const [[cid]] = peer.db.query(
      "SELECT c.id FROM cards c JOIN notes n ON n.id=c.nid WHERE n.flds LIKE 'Closest star to Earth?%'",
    );
    peer.db.invoke("SetDeck", { cardIds: [cid], deckId: id });
    const push = () => peer.step(false, AbortSignal.timeout(5000));
    await push();
    await local.step(false, AbortSignal.timeout(5000));
    local.db.close();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Browser",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, { reducedMotion: "reduce" });
    page.setDefaultTimeout(6000);
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400 && response.url().endsWith("/api"))
        failures.push(response.request().postDataJSON().command);
    });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.goto(api.url);
    await page.locator(".queue button[aria-label=Stars]").first().click();
    await button("Study deck").click();
    // Check the question, then its answer, before deleting on the
    // other device. This separates initial rendering failures from
    // failures to keep the already-revealed answer during replay.
    const frame = activeStudyFrame(page);
    await frame.getByText("Closest star to Earth?", { exact: true }).waitFor();
    await revealStudyAnswer(page);
    const face = frame.getByText("The Sun", { exact: true });
    await face.waitFor();
    await button("Easy").waitFor();
    peer.db.invoke("RemoveDecks", { dids: [id] });
    await push();
    await button("Finish review").waitFor();
    assert(await face.isVisible());
    assert.equal(await button("Easy").count(), 0);
    await page.keyboard.press("4");
    await button("Finish review").click();
    await button("Back to library").click();
    await page.locator(".queue button[aria-label=Default]").first().waitFor();
    assert.equal(await page.locator(".queue button[aria-label=Stars]").count(), 0);
    await button("Close details").click();
    await button("Start studying Default").click();
    await activeStudyFrame(page).getByText("Largest planet?", { exact: true }).waitFor();
    assert.equal((await engine.call("library", {})).reviewed, 0);
    assert.deepEqual(failures, []);
  },
);
