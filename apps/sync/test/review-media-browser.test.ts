import { silentWav } from "../../../packages/anki-renderer/test/fixtures/silence.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import { listen } from "../../api/src/server.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import { openPage, fixture } from "./fixture.ts";

test(
  "missing media pauses timed grades until the card is deferred or all files arrive in place",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 40000 },
  async (t) => {
    const { mac, phone, config, configFor, startRelay, cleanup, connect } = fixture(t);
    config.url = (await startRelay()).url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const author = connect(mac);
    const ids = author.db.query("SELECT id,nid FROM cards ORDER BY due");
    for (const [index, [, nid]] of ids.slice(0, 2).entries()) {
      const note = author.db.invoke<{ fields: string[] }>("GetNote", { nid });
      // A query can contain a path. An unrelated attribute can contain
      // '>' or even a fake src. Only the actual picture should gate grading.
      note.fields[0] +=
        index === 0
          ? '<img title="a > b" src="missing%200.svg?size=1/2#map">'
          : '<img alt=" src=decoy.png" src="missing%201.svg">';
      author.db.invoke("UpdateNotes", { notes: [note] });
    }
    // The renderer extracts this sound into a playlist. The question
    // has no media and must not check the hidden answer ahead of time.
    const audio = author.db.invoke<{ fields: string[] }>("GetNote", { nid: ids[2][1] });
    audio.fields[1] += '<img src="answer.svg">[sound:answer.wav]';
    author.db.invoke("UpdateNotes", { notes: [audio] });
    const presets = presetCommands(author.db),
      view = presets.deckPresets({ deckId: 1 });
    presets.saveDeckPreset({
      ticket: view.ticket,
      presetId: view.assigned,
      changes: {
        secondsToShowQuestion: 0.2,
        secondsToShowAnswer: 0.2,
        answerAction: "ANSWER_ACTION_ANSWER_HARD",
      },
    });
    await author.step(false, AbortSignal.timeout(5000));
    author.db.close();
    const peer = connect(phone);
    await peer.step(false, AbortSignal.timeout(5000));
    const media = openOrbitMedia(join(phone, "collection.media"), configFor(phone));
    cleanup.push(() => media.close());

    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Review",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, {
      viewport: { width: 390, height: 760 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(8000);
    const errors: string[] = [];
    const reads: string[][] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      if (!req.url().endsWith("/api")) return;
      const { command, input } = req.postDataJSON();
      if (command === "reviewMediaReady") reads.push(input.names);
    });
    await page.goto(api.url);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const frame = activeStudyFrame(page);
    await button("Start studying Default").click();
    const defer = button("Bury until tomorrow");
    await defer.waitFor();
    const image = frame.locator("#qa img").first();
    await image.waitFor({ state: "attached" });
    const original = await image.elementHandle();
    assert.deepEqual(reads[0], ["missing 0.svg"]);
    // Wait beyond both configured deadlines. The same manual action
    // should still be available even with auto advance enabled.
    const verifyPaused = async (action: string) => {
      await page.keyboard.press("Shift+A");
      await page.getByText(/Auto advance paused/).waitFor();
      await sleep(600);
      assert(await button(action).isVisible());
      await button("Auto advance on").click();
    };
    await verifyPaused("Show answer");
    writeFileSync(
      join(phone, "collection.media", "missing 0.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="74" height="36"/>',
    );
    await media.step(false);
    await defer.waitFor({ state: "detached" });
    await image.evaluate((el) => (el as HTMLImageElement).decode());
    assert(
      await original.evaluate(
        (el) => el.isConnected && (el as HTMLImageElement).naturalWidth === 74,
      ),
    );
    await revealStudyAnswer(page);
    await button("Good").click();

    await defer.waitFor();
    await revealStudyAnswer(page);
    await button("Good").waitFor();
    await verifyPaused("Good");
    await defer.click();
    await frame.getByText("Earth’s natural satellite?", { exact: true }).waitFor();
    assert.equal(await defer.count(), 0);
    assert(reads.every((names) => names.length === 1 && names[0].startsWith("missing ")));
    await revealStudyAnswer(page);
    await defer.waitFor();
    assert.deepEqual(reads.at(-1), ["answer.svg", "answer.wav"]);
    const replay = button("Replay audio");
    await replay.waitFor();

    // The picture arrives while the answer is visible. The recording
    // is still missing, so the timer must remain blocked on this turn.
    const answer = frame.locator(".orbit-answer");
    const originalAnswer = await answer.elementHandle();
    writeFileSync(
      join(phone, "collection.media", "answer.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"/>',
    );
    await media.step(false);
    const card = await originalAnswer.ownerFrame();
    assert(card);
    await card.waitForFunction(
      () => document.querySelector<HTMLImageElement>(".orbit-answer img")?.naturalWidth === 96,
    );
    await answer.locator("img").evaluate((el) => (el as HTMLImageElement).decode());
    assert(await defer.isVisible());
    await verifyPaused("Good");

    writeFileSync(join(phone, "collection.media", "answer.wav"), silentWav(800));
    await media.step(false);
    await defer.waitFor({ state: "detached" });
    await replay.click();
    await card.waitForFunction(() => {
      const audio = document.querySelector<HTMLAudioElement>("#orbit-playback audio");
      return audio?.ended && audio.duration === 0.1;
    });
    assert(await originalAnswer.evaluate((el) => el.isConnected));

    // Wait for the local grade before checking the outbox. An empty
    // outbox before the write would let us check the peer too early.
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api") &&
        response.request().postDataJSON().command === "gradeStudyCard",
    );
    await button("Good").click();
    assert((await saved).ok());
    const deadline = Date.now() + 8000;
    while ((await engine.call("orbitLocalStatus", {}))?.pending) {
      assert(Date.now() < deadline, "timed out waiting for the queue edit");
      await sleep(40);
    }
    await peer.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(peer.db.query("SELECT cid,ease FROM revlog ORDER BY id"), [
      [ids[0][0], 3],
      [ids[2][0], 3],
    ]);
    assert.deepEqual(peer.db.query("SELECT queue,reps FROM cards WHERE id=?", [ids[1][0]]), [
      [-3, 0],
    ]);
    assert.deepEqual(errors, []);
  },
);
