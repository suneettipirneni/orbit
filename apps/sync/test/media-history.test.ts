import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openMediaJournal } from "../../../packages/anki-core/src/index.ts";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { listen } from "../../api/src/server.ts";
import { digest } from "../pairing/format.ts";
import { devices } from "./media-fixture.ts";
import { openPage, fixture } from "./fixture.ts";

test(
  "offline downloads recover both versions after deletion and reject unrelated or damaged objects",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { config, configFor, mac, phone, cleanup, startRelay } = fixture(t);
    const relay = await startRelay();
    config.url = relay.url;
    const name = "chart.png";
    const [a, b] = [mac, phone].map((folder) => {
      const directory = join(folder, "collection.media");
      mkdirSync(directory, { recursive: true });
      const media = openOrbitMedia(directory, configFor(folder));
      cleanup.push(() => media.close());
      return { ...media, path: join(directory, name) };
    });
    writeFileSync(a.path, "base");
    await a.step(false);
    await b.step(false);
    writeFileSync(a.path, "rainfall");
    writeFileSync(b.path, "temperature");
    for (const device of [a, b]) await device.pending();
    for (const device of [a, b, a]) await device.step(false);
    unlinkSync(a.path);
    await a.step(false);
    await relay.close();
    a.close();
    b.close();

    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "History",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const previous = digest(Buffer.from("rainfall"));
    const incoming = digest(Buffer.from("temperature"));
    assert.deepEqual(await engine.call("orbitMediaConflictPage", { before: null }), {
      entries: [{ cursor: 3, name, previous, incoming }],
      next: null,
    });
    // The field also sees the original before the ordered overwrite
    // and the recording removed after the conflict.
    assert.deepEqual(await engine.call("orbitMediaConflictPage", { before: null, name }), {
      entries: [
        { cursor: 4, name, previous: incoming, incoming: null },
        { cursor: 3, name, previous, incoming },
        { cursor: 2, name, previous: digest(Buffer.from("base")), incoming: null },
      ],
      next: null,
    });
    // A digest in the archive is insufficient. The requested version must
    // belong to the selected conflict, even for a valid local API session.
    const url = new URL(api.url);
    for (const input of [
      { cursor: 3, digest: digest(Buffer.from("base")) },
      { cursor: 4, digest: previous },
      { cursor: 4, digest: incoming },
      { cursor: 3, digest: "../state.sqlite" },
    ]) {
      const response = await fetch(new URL("/api", url), {
        method: "POST",
        headers: {
          Authorization: "Bearer " + url.hash.slice(1),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ command: "downloadRetainedAttachment", input }),
      });
      assert.equal(response.ok, false);
      assert.notEqual(response.status, 403);
    }
    // A matching digest alone must not let one field claim another
    // file's history, even if both copies are present in the archive.
    const mismatched = await fetch(new URL("/api", url), {
      method: "POST",
      headers: {
        Authorization: "Bearer " + url.hash.slice(1),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        command: "copyRetainedAttachment",
        input: { cursor: 3, digest: previous, name: "other.png" },
      }),
    });
    assert.equal(mismatched.status, 400);
    assert.match(await mismatched.text(), /Reopen the saved version/);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, { viewport: { width: 390, height: 800 } });
    page.setDefaultTimeout(6000);
    // A failed cold read must stay inside the dialog. Retrying should
    // ask the local journal again even with the relay still offline.
    let reads = 0;
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON()?.command === "orbitMediaConflictPage" && ++reads === 1)
        return route.fulfill({ status: 500, json: { error: "Read interrupted" } });
      return route.continue();
    });
    await page.goto(api.url);
    await page.getByRole("button", { name: /Saved attachment versions/ }).click();
    const dialog = page.getByRole("dialog", { name: "Saved attachment versions" });
    await dialog.getByRole("button", { name: "Retry" }).click();
    await dialog.getByText(name).waitFor();
    assert.equal(reads, 2);
    for (const [version, contents] of [
      ["earlier", "rainfall"],
      ["later", "temperature"],
    ]) {
      const download = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download " + version + " version" }).click();
      const saved = await download;
      assert.equal(saved.suggestedFilename(), "attachment-3-" + version + ".png");
      assert.equal(readFileSync(await saved.path(), "utf8"), contents);
    }
    writeFileSync(join(mac, "orbit-media", previous), "damaged");
    await dialog.getByRole("button", { name: "Download earlier version" }).click();
    await dialog
      .getByRole("alert")
      .getByText(/verify this copy/)
      .waitFor();
    assert(!existsSync(a.path));
    assert.equal((await engine.call("orbitMediaStatus", {}))?.pending, 0);
  },
);

test("older conflicts keep their page boundary when new attachments arrive", async (t) => {
  const group = fixture(t);
  const [a, b] = [group.mac, group.phone].map((folder) => {
    const directory = join(folder, "collection.media");
    mkdirSync(directory, { recursive: true });
    const media = openOrbitMedia(directory, group.configFor(folder));
    group.cleanup.push(() => media.close());
    return { ...media, directory };
  });
  // Give both devices the same ordered receipts. Stop a page just before
  // its oldest row, then add another conflict before requesting the rest.
  let cursor = 0;
  async function compete(i: number) {
    for (const [device, bytes] of [
      [a, "one"],
      [b, "two"],
    ] as const)
      writeFileSync(join(device.directory, i + ".wav"), bytes);
    const packets = [...(await a.pending()).packets, ...(await b.pending()).packets];
    assert.equal(packets.length, 2);
    for (const packet of packets) {
      cursor++;
      for (const device of [a, b]) await device.apply(cursor, packet);
    }
  }
  for (let i = 1; i <= 21; i++) await compete(i);
  const page = await a.conflicts(null);
  assert.equal(page.entries.length, 20);
  assert.equal(page.next, 4);
  await compete(22);
  const older = await a.conflicts(page.next);
  assert.deepEqual(
    older.entries.map((entry) => entry.cursor),
    [2],
  );
  assert.equal(older.next, null);
  // The field editor can jump past a full page of unrelated files.
  assert.deepEqual(await a.conflicts(null, "1.wav"), older);
  assert.deepEqual(await a.conflicts(2, "1.wav"), { entries: [], next: null });
  assert.equal((await a.conflicts(null)).entries[0].cursor, 44);
});

test("sharing an older recording leaves the archive and live recording unchanged", async (t) => {
  const { mac, phone, open, config } = await devices(t);
  const sender = open(mac);
  const reader = open(phone);
  const name = "lecture.wav";
  for (const content of ["earlier", "later"]) {
    writeFileSync(sender.path(name), content);
    await sender.step(false);
    await reader.step(false);
  }
  const before = await reader.pending();
  const cache = join(phone, "cache");
  mkdirSync(cache);
  const journal = openMediaJournal(join(phone, "collection.media"), config.key);
  const hash = digest(Buffer.from("earlier"));
  // The share sheet owns the exported copy and may remove it immediately.
  const { path } = await journal<{ path: string }>("exportConflict", {
    cursor: 2,
    digest: hash,
    cache,
  });
  assert.equal(readFileSync(path, "utf8"), "earlier");
  unlinkSync(path);
  assert.equal(readFileSync(join(phone, "orbit-media", hash), "utf8"), "earlier");
  assert.equal(readFileSync(reader.path(name), "utf8"), "later");
  assert.deepEqual(await reader.pending(), before);
});

test("a deleted version has no download while an empty replacement still has a digest", async (t) => {
  const { mac, phone, open } = await devices(t);
  const a = open(mac),
    b = open(phone);
  const name = "lecture.wav";
  writeFileSync(a.path(name), "first");
  await a.step(false);
  await b.step(false);
  unlinkSync(a.path(name));
  writeFileSync(b.path(name), "");
  for (const device of [a, b]) await device.pending();
  for (const device of [a, b, a]) await device.step(false);
  for (const device of [a, b]) {
    assert.deepEqual((await device.conflicts(null)).entries, [
      { cursor: 3, name, previous: null, incoming: digest(Buffer.alloc(0)) },
    ]);
    assert.equal(readFileSync(device.path(name)).length, 0);
  }
});
