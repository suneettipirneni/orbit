import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { listen } from "../../api/src/server.ts";
import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import { openPage, fixture, startRelay } from "./fixture.ts";

// Keep the IDs, order and page shape intact. The reader knows which
// packet belongs here but only its own key can detect a changed body.
function replaceAudio(directory: string, body: string) {
  using db = new DatabaseSync(join(directory, "media.sqlite"));
  assert.equal(db.prepare("UPDATE changes SET body=? WHERE cursor=2").run(body).changes, 1);
}

test(
  "attachment repair resumes at the first unreadable file while grades continue syncing",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 40000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { mac, phone, config, configFor, connect, relay, cleanup } = fixture(t);
    const original = await startRelay(cleanup, relay);
    config.url = original.url;
    const port = Number(new URL(config.url).port);
    const sender = connect(phone);
    const folder = join(phone, "collection.media");
    mkdirSync(folder, { recursive: true });
    const media = openOrbitMedia(folder, configFor(phone));
    cleanup.push(() => media.close());
    const files = ["moon.png", "voice.mp3", "sun.png"];
    // Capture each addition separately so directory ordering cannot
    // decide which file sits at the damaged position.
    for (const file of files) {
      writeFileSync(join(folder, file), "contents of " + file);
      await media.pending();
    }
    const saved = (await media.pending()).packets;
    assert.equal(saved.length, 3);
    assert.equal((await media.step(false)).cursor, 3);
    await original.close();
    const audio = saved[1].body;
    replaceAudio(relay, (audio.startsWith("0") ? "1" : "0") + audio.slice(1));
    const damaged = await startRelay(cleanup, relay, port);

    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Media Recovery",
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
    page.setDefaultTimeout(8000);
    let attempts = 0;
    page.on("request", (req) => {
      if (req.url().endsWith("/api") && req.postDataJSON().command === "orbitMediaStep") attempts++;
    });
    const warning = page
      .getByRole("status")
      .filter({ hasText: "couldn’t verify attachment change 2" });
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    const local = (name: string) => join(mac, "collection.media", name);
    await page.goto(api.url);
    await warning.waitFor();
    assert.equal((await engine.call("orbitMediaStatus", {}))?.cursor, 1);
    assert.deepEqual(
      files.map((file) => existsSync(local(file))),
      [true, false, false],
    );
    const before = attempts;
    await button("Start studying Default").click();
    await revealStudyAnswer(page);
    await button("Easy").click();
    await activeStudyFrame(page).getByText("Largest planet?").waitFor();
    await sender.step(true, AbortSignal.timeout(6000));
    assert.deepEqual(sender.db.query("SELECT ease FROM revlog"), [[4]]);
    await button("End session").click();
    await button("Back to library").click();
    await warning.waitFor();
    assert.equal(attempts, before);

    await damaged.close();
    replaceAudio(relay, audio);
    await startRelay(cleanup, relay, port);
    await button("Retry sync").click();
    await warning.waitFor({ state: "detached" });
    assert.equal((await engine.call("orbitMediaStatus", {}))?.cursor, 3);
    for (const file of files)
      assert.equal(readFileSync(local(file), "utf8"), "contents of " + file);
  },
);
