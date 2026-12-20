import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import { openPage, fixture, startRelay } from "./fixture.ts";

// Both relays start with the same access registry. Populate the backup
// through ordinary HTTP requests, without modifying any open database.
async function paired(t: TestContext) {
  const { mac, phone, config, configFor, cleanup, connect, relay } = fixture(t);
  const backup = join(relay, "..", "backup");
  cpSync(relay, backup, { recursive: true });
  const primary = await startRelay(cleanup, relay);
  const restored = await startRelay(cleanup, backup);
  const open = (profile: string, url = primary.url) => {
    const folder = join(profile, "collection.media");
    mkdirSync(folder, { recursive: true });
    const client = openOrbitMedia(folder, { ...configFor(profile), url });
    cleanup.push(() => client.close());
    return { ...client, file: (name: string) => join(folder, name) };
  };
  async function replay(packets: { id: string; body: string }[]) {
    const response = await fetch(new URL("/v1/media", restored.url), {
      method: "POST",
      headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
      body: JSON.stringify({ cursor: 0, packets }),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(response.status, 200);
    return (await response.json()).head;
  }
  return { mac, phone, relay, primary, restored, open, replay, cleanup, config, connect };
}

test("a preview remembered across restart checks the unseen history before uploading a local file", async (t) => {
  const { mac, phone, open, restored, replay } = await paired(t);
  const sender = open(mac);
  const photo = Buffer.alloc(160000, 7);
  writeFileSync(sender.file("archive.jpg"), photo);
  const first = await sender.pending();
  assert.equal(first.packets.length, 1);
  assert.equal(await replay(first.packets), 1);
  await sender.step(false);
  await sender.step(false);
  writeFileSync(sender.file("due.wav"), "play now");
  assert.equal((await sender.step(false)).cursor, 3);

  // Both servers have row one. Only the primary has rows two and three.
  const reader = open(phone);
  reader.prioritize(["[sound:due.wav]"]);
  const page = await reader.step(false);
  assert.equal(page.cursor, 1);
  assert.equal(page.receiving, 1);
  assert.equal(readFileSync(reader.file("due.wav"), "utf8"), "play now");
  assert(!existsSync(reader.file("archive.jpg")));
  writeFileSync(reader.file("offline.png"), "offline edit");
  const saved = await reader.pending();
  assert.equal(saved.receipt?.cursor, 3);
  assert.equal(saved.receipt.checkpoint, (await sender.pending()).checkpoint);
  assert.equal(saved.packets.length, 1);
  reader.close();

  // Recovery needs row one again, but the preview already proves
  // history through three. The older server must still reject uploads.
  const folder = join(phone, "orbit-media");
  const part = readdirSync(folder).find((name) => name.endsWith(".part"));
  assert(part);
  unlinkSync(join(folder, part));
  const interrupted = open(phone, restored.url);
  const paused = await interrupted.step(false);
  assert.equal(paused.historyMismatch, true);
  assert.equal(paused.receiving, 1);
  assert.deepEqual(await interrupted.pending(), saved);
  assert.equal(await replay([]), 1);
  assert.equal(readFileSync(interrupted.file("due.wav"), "utf8"), "play now");
  interrupted.close();

  const resumed = open(phone);
  for (let n = 0; n < 5 && (await resumed.status()).cursor < 4; n++) await resumed.step(false);
  assert.deepEqual(await resumed.status(), { cursor: 4, receiving: 0, conflicts: 0, pending: 0 });
  assert.equal((await resumed.pending()).receipt, undefined);
  assert.deepEqual(readFileSync(resumed.file("archive.jpg")), photo);
  await sender.step(false);
  assert.equal(readFileSync(sender.file("offline.png"), "utf8"), "offline edit");
});

test("attachment history survives upgrading both journals and detects a changed earlier file", async (t) => {
  const { mac, phone, relay, primary, restored, open, replay, cleanup } = await paired(t);
  const sender = open(mac),
    reader = open(phone);
  async function add(name: string) {
    writeFileSync(sender.file(name), name);
    const [packet] = (await sender.pending()).packets;
    await sender.step(false);
    return packet;
  }
  await add("first.jpg");
  const last = await add("last.jpg");
  assert.equal((await reader.step(false)).cursor, 2);
  const saved = await reader.pending();
  reader.close();
  const different = await add("different.jpg");
  sender.close();
  assert.equal(await replay([different, last]), 2);
  await primary.close();

  // Removing only the new tables in these closed test copies reproduces
  // the old on-disk format. Rebuild from IDs without rescanning file bytes.
  for (const [file, table] of [
    [join(phone, "orbit-media", "state.sqlite"), "orbit_checkpoint"],
    [join(relay, "media.sqlite"), "checkpoints"],
  ]) {
    using db = new DatabaseSync(file);
    db.exec("DROP TABLE " + table);
  }
  const wrong = open(phone, restored.url);
  assert.deepEqual(await wrong.pending(), saved);
  assert.equal((await wrong.step(false)).historyMismatch, true);
  assert(!existsSync(wrong.file("different.jpg")));
  wrong.close();
  const upgraded = await startRelay(cleanup, relay);
  const recovered = open(phone, upgraded.url);
  assert.equal((await recovered.step(false)).cursor, 3);
  assert.equal(readFileSync(recovered.file("different.jpg"), "utf8"), "different.jpg");
});

test(
  "React explains an attachment restore while grades keep reaching the other device",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 35000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { mac, phone, config, open, restored, connect, cleanup, replay } = await paired(t);
    const local = open(mac);
    writeFileSync(local.file("illustration.png"), "verified bytes");
    const saved = await local.pending();
    assert.equal((await local.step(false)).cursor, 1);
    local.close();

    // Both copies know the same collection. Only the media server has
    // lost a row. A grade must be able to reach the peer before repair.
    config.url = restored.url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const peer = connect(phone);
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
    page.setDefaultTimeout(8000);
    await page.goto(api.url);
    const notice = page.getByRole("status").filter({ hasText: "Attachment sync paused" });
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await notice.waitFor();
    await button("Start studying Default").click();
    await revealStudyAnswer(page);
    await button("Easy").click();
    await activeStudyFrame(page).getByText("Largest planet?").waitFor();
    await peer.step(true, AbortSignal.timeout(6000));
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    await button("End session").click();
    await button("Back to library").click();
    await notice.waitFor();

    assert.equal(await replay(saved.packets), 1);
    await button("Retry sync").click();
    await notice.waitFor({ state: "detached" });
    assert.equal(readFileSync(local.file("illustration.png"), "utf8"), "verified bytes");
    assert.equal((await engine.call("orbitMediaStatus", {}))?.cursor, 1);
  },
);

test("rereading lost chunks still proves the full saved cursor before sending offline edits", async (t) => {
  const { mac, phone, open, restored, replay } = await paired(t);
  const sender = open(mac);
  const reader = open(phone);
  const bytes = Buffer.alloc(400000, 21);
  writeFileSync(sender.file("photo.jpg"), bytes);
  for (let i = 0; i < 2; i++) {
    await sender.step(false);
    await reader.step(false);
  }
  writeFileSync(reader.file("offline.txt"), "new");
  const before = await reader.pending();
  assert.equal(before.cursor, 2);
  assert.equal(before.packets.length, 1);
  assert.equal(before.receipt, undefined);
  reader.close();
  const folder = join(phone, "orbit-media");
  const part = readdirSync(folder).find((name) => name.endsWith(".part"));
  assert(part);
  unlinkSync(join(folder, part));

  // Both the saved file and this backup now start at zero. Matching
  // zero is insufficient, because the device previously accepted two.
  const wrong = open(phone, restored.url);
  assert.equal((await wrong.step(false)).historyMismatch, true);
  assert.deepEqual(await wrong.pending(), before);
  assert.equal(await replay([]), 0);
  wrong.close();
  const same = open(phone);
  const first = await same.step(false);
  assert.equal(first.cursor, 2);
  assert.equal(first.pending, 1);
  assert.equal(first.changed, false);
  // The tiny text echo fits in the same page as the second repair
  // chunk. Only that new row may advance the cursor and clear the edit.
  const second = await same.step(false);
  assert.equal(second.cursor, 3);
  assert.equal(second.pending, 0);
  assert.equal(second.receiving, 1);
  assert(!existsSync(same.file("photo.jpg")));
  for (let i = 0; i < 5 && (await sender.status()).pending; i++) await sender.step(false);
  for (let i = 0; i < 5 && (await same.status()).cursor < 5; i++) await same.step(false);
  assert.deepEqual(await same.status(), { cursor: 5, receiving: 0, conflicts: 0, pending: 0 });
  assert.deepEqual(readFileSync(same.file("photo.jpg")), bytes);
  assert.equal(readFileSync(sender.file("offline.txt"), "utf8"), "new");
});
