import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { listen } from "../../api/src/server.ts";
import { digest } from "../pairing/format.ts";
import { openPage, fixture } from "./fixture.ts";

test(
  "recovering a saved recording in one draft leaves the other note and shared file intact",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const group = fixture(t);
    const { mac, phone, config, cleanup, configFor } = group;
    config.url = (await group.startRelay()).url;
    const name = "voice.mp3";
    const [a, b] = [mac, phone].map((folder) => {
      const directory = join(folder, "collection.media");
      mkdirSync(directory, { recursive: true });
      const media = openOrbitMedia(directory, configFor(folder));
      cleanup.push(() => media.close());
      return { ...media, directory, path: join(directory, name) };
    });
    writeFileSync(a.path, "first");
    writeFileSync(b.path, "second");
    for (const device of [a, b]) await device.pending();
    for (const device of [a, b, a]) await device.step(false);
    const image = "night sky.png";
    const picture = '<img alt="night sky.png" src="night%20sky.png">';
    writeFileSync(join(a.directory, image), "sky");
    writeFileSync(join(b.directory, image), "stars");
    for (const device of [a, b]) await device.pending();
    for (const device of [a, b, a]) await device.step(false);
    a.close();
    const original = "voice.mp3 [sound:voice.mp3] [sound:voice.mp3]" + picture;
    const { db } = group.connect(mac);
    for (const [nid] of db.query(
      "SELECT id FROM notes WHERE sfld IN ('Largest planet?', 'Closest star to Earth?')",
    )) {
      const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
      note.fields[1] = original;
      db.invoke("UpdateNotes", { notes: [note] });
    }
    db.close();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Field recovery",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    await engine.call("orbitPause", { paused: true });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, {
      reducedMotion: "reduce",
      viewport: { width: 1440, height: 900 },
    });
    page.setDefaultTimeout(5000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await page.goto(api.url);
    await button("Card browser").click();
    await button("Largest planet?").click();
    await button("Edit note").click();
    await button("Saved versions").click();
    const hash = digest(Buffer.from("first"));
    const archive = join(mac, "orbit-media", hash);
    writeFileSync(archive, "damaged");
    await button("Use earlier version").click();
    await page.getByText(/Your field is unchanged/).waitFor();
    assert(await button("Save changes").isDisabled());
    writeFileSync(archive, "first");
    await button("Use earlier version").click();
    const copy = "recovered-2-" + hash.slice(0, 32) + ".mp3";
    const chips = page.locator('[data-sound="' + copy + '"]');
    await chips.first().waitFor();
    assert.equal(await chips.count(), 2);
    assert.equal(readFileSync(join(a.directory, copy), "utf8"), "first");
    assert.equal(readFileSync(a.path, "utf8"), "second");
    // Leaving the editor after a copy cannot commit the note. Selecting
    // it again should reuse the identical file, even while sync is paused.
    await button("Cancel").click();
    await button("Discard changes").click();
    await button("Edit note").click();
    await page.locator('[data-sound="voice.mp3"]').first().waitFor();
    assert(await button("Save changes").isDisabled());
    await button("Saved versions").click();
    await button("Use earlier version").click();
    await chips.first().waitFor();
    await button("Saved versions").click();
    await button("Use later version").click();
    const recoveredImage = "recovered-4-" + digest(Buffer.from("stars")).slice(0, 32) + ".png";
    await page.locator('[data-anki-source="' + recoveredImage + '"]').waitFor();
    await button("Save changes").click();
    await button("Save changes").waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    await page.close();
    assert(!existsSync(join(b.directory, copy)));

    // Only the regular note save enters the collection outbox. Deliver
    // that stream first so a missing attachment cannot block the edit.
    await engine.call("orbitPause", { paused: false });
    for (const command of ["orbitSyncStep", "orbitMediaStep"] as const) {
      for (let i = 0; ; i++) {
        assert(i < 10);
        const result = await engine.call(command, { wait: false });
        if (!result?.more && !result?.pending) break;
      }
    }
    const peer = group.connect(phone);
    await peer.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(
      peer.db.query(
        "SELECT flds FROM notes WHERE sfld IN ('Largest planet?', 'Closest star to Earth?') ORDER BY sfld",
      ),
      [
        ["Closest star to Earth?\x1f" + original],
        [
          "Largest planet?\x1fvoice.mp3 [sound:" +
            copy +
            "] [sound:" +
            copy +
            "]" +
            picture.replace("night%20sky.png", recoveredImage),
        ],
      ],
    );
    await b.step(false);
    assert.equal(readFileSync(join(b.directory, copy), "utf8"), "first");
    assert.equal(readFileSync(b.path, "utf8"), "second");
    assert.equal(readFileSync(join(b.directory, recoveredImage), "utf8"), "stars");
  },
);
