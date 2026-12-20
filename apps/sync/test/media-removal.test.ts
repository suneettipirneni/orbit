import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { listen } from "../../api/src/server.ts";
import { digest } from "../pairing/format.ts";
import { openMediaJournal } from "../../../packages/anki-core/src/index.ts";
import { devices } from "./media-fixture.ts";
import { openPage, fixture } from "./fixture.ts";

async function removedWhileOffline(t: TestContext) {
  const group = fixture(t);
  const { mac, phone, config, configFor, cleanup } = group;
  config.url = (await group.startRelay()).url;
  const name = "voice.mp3";
  const [a, b] = [mac, phone].map((folder) => {
    const directory = join(folder, "collection.media");
    mkdirSync(directory, { recursive: true });
    const media = openOrbitMedia(directory, configFor(folder));
    cleanup.push(() => media.close());
    return { ...media, path: join(directory, name) };
  });
  writeFileSync(b.path, "recording");
  await b.step(false);
  await a.step(false);

  // The Mac saves offline. The phone sees an unreferenced file and
  // removes it. Its deletion really is based on the latest file bytes,
  // so there is no competing attachment upload for the inbox to show.
  const { db } = group.connect(mac);
  const [[nid]] = db.query("SELECT id FROM notes WHERE sfld='Largest planet?'");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = "[sound:voice.mp3]";
  db.invoke("UpdateNotes", { notes: [note] });
  db.close();
  unlinkSync(b.path);
  await b.step(false);
  await a.step(false);
  assert(!existsSync(a.path));
  a.close();
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const engine = startWorkspaceEngine({
    databasePath: join(mac, "collection.anki2"),
    profile: "Recovery",
  });
  cleanup.push(async () => {
    engine.close();
    await engine.closed;
  });
  await engine.call("orbitPause", { paused: true });
  return { cleanup, engine, name, path: a.path, hash: digest(Buffer.from("recording")) };
}

test("ordered removals are recoverable only from the matching field history", async (t) => {
  const { engine, name, path, hash } = await removedWhileOffline(t);
  const page = (name?: string) => engine.call("orbitMediaConflictPage", { before: null, name });
  assert.deepEqual(await page(), { entries: [], next: null });
  assert.deepEqual(await page("other.mp3"), { entries: [], next: null });
  assert.deepEqual(await page(name), {
    entries: [{ cursor: 2, name, previous: hash, incoming: null }],
    next: null,
  });
  assert(!existsSync(path));
});

test(
  "an offline note can reclaim its deleted recording while paused without a file conflict",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { cleanup, engine, path, hash } = await removedWhileOffline(t);
    const api = await listen(engine.call, false);
    cleanup.push(() => api.close());
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, { reducedMotion: "reduce" });
    page.setDefaultTimeout(6000);
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await page.goto(api.url);
    for (const label of [
      "Card browser",
      "Largest planet?",
      "Edit note",
      "Saved versions",
      "Use earlier version",
    ])
      await button(label).click();
    const copy = "recovered-2-" + hash.slice(0, 32) + ".mp3";
    await page
      .locator('[data-sound="' + copy + '"]')
      .first()
      .waitFor();
    assert.equal(readFileSync(join(dirname(path), copy), "utf8"), "recording");
    assert(!existsSync(path));
    await button("Save changes").click();
    await button("Save changes").waitFor({ state: "hidden" });
    await button("Edit note").click();
    await page
      .locator('[data-sound="' + copy + '"]')
      .first()
      .waitFor();
    assert(await button("Save changes").isDisabled());
    assert(!existsSync(path));
  },
);

test("a file added and removed in one relay page can be copied from the native archive", async (t) => {
  const { mac, phone, open, config } = await devices(t);
  const sender = open(mac);
  const receiver = open(phone);
  const name = "short-lived.mp3";
  const bytes = Buffer.from("short-lived");
  writeFileSync(sender.path(name), bytes);
  await sender.pending();
  unlinkSync(sender.path(name));
  assert.equal((await sender.pending()).packets.length, 2);
  await sender.step(false);
  assert.equal((await receiver.step(false)).cursor, 2);
  assert(!existsSync(receiver.path(name)));

  // Use the same private-copy operation as iOS. A digest without the
  // correct name and cursor cannot select any object in the archive.
  const rpc = openMediaJournal(dirname(receiver.path(name)), config.key);
  const choice = { cursor: 2, name, digest: digest(bytes) };
  await assert.rejects(rpc("recoverConflict", { ...choice, name: "other.mp3" }));
  await assert.rejects(rpc("recoverConflict", { ...choice, cursor: 1 }));
  const copy = await rpc<{ name: string }>("recoverConflict", choice);
  assert.deepEqual(readFileSync(receiver.path(copy.name)), bytes);
  assert(!existsSync(receiver.path(name)));
});
