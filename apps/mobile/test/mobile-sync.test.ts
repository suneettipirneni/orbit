import { mount, id, study } from "./mobile-host.js";
import { device } from "./platform.js";
import { act } from "react-test-renderer";
import test from "node:test";
import assert from "node:assert/strict";
import { pairingCode } from "@orbit/study-sync/pairing";
const { syncClient } = await import("../src/sync.ts");

test("opening an attachment version changes only the field draft", async (t) => {
  const media = { ...syncClient.media.getSnapshot(), cursor: 5 };
  t.mock.method(syncClient.media, "getSnapshot", () => media);
  const changes: string[] = [];
  const busy: boolean[] = [];
  device.module.orbitMediaJournal = async (request) => {
    const input = JSON.parse(request);
    assert.equal(input.name, "diagram.png");
    if (input.action === "recoverConflict") {
      if (input.digest === "missing") throw Error("missing");
      return JSON.stringify({ name: "copy.png" });
    }
    return JSON.stringify({
      entries: [
        { name: input.name, cursor: input.before ?? 5, previous: "missing", incoming: "saved" },
      ],
      next: input.before ? null : 3,
    });
  };
  const { text, press } = await mount(t, "field", {}, 390, {
    html: '<img src="diagram.png">diagram.png',
    disabled: false,
    busy: (value: boolean) => busy.push(value),
    change: (value: string) => changes.push(value),
  });
  await press("Saved versions");
  assert.match(text(), /Change 5/);
  await press("Older");
  assert.match(text(), /Change 3/);
  await press("Newest");
  await press("Use earlier version");
  assert.match(text(), /field is unchanged/);
  assert.deepEqual(changes, []);
  await press("Use later version");
  assert.deepEqual(changes, ['<img src="copy.png">diagram.png']);
  assert.deepEqual(busy, [true, false, true, false]);
});

test("pending reviews and attachments open separate inboxes", async (t) => {
  const media = { ...syncClient.media.getSnapshot(), conflicts: 1 };
  const status = { ...syncClient.getSnapshot(), conflicts: 2 };
  t.mock.method(syncClient.media, "getSnapshot", () => media);
  t.mock.method(syncClient, "getSnapshot", () => status);
  const { press } = await mount(t, "notice");
  await press("Saved attachment versions (1)");
  await press("Compare 2 saved changes");
  assert.deepEqual(device.routes, ["/attachment-history", "/conflicts"]);
});

test("camera accepts a single frame and waits for pairing confirmation", async (t) => {
  device.granted = true;
  t.after(() => delete device.granted);
  const invitation = pairingCode({
    version: 2,
    token: "a".repeat(64),
    manifest: "b".repeat(64),
    url: "https://relay.example/v1/changes",
    secret: "c".repeat(43) + "=",
  });
  const { all, press, text } = await mount(t, "sync");
  await press("Scan QR code");
  const scan = all("CameraView")[0].props.onBarcodeScanned;
  await act(async () => {
    scan({ data: "invalid" });
    scan({ data: invitation });
  });
  assert.match(text(), /wasn’t an Orbit pairing code/);
  await press("Scan QR code");
  await act(async () => all("CameraView")[0].props.onBarcodeScanned({ data: invitation }));
  assert.match(text(), /relay.example/);
  await press("Cancel");
  assert.match(text(), /Sync your collection/);
});

for (const width of [390, 1024])
  test("tablet navigation reserves a separate library tab at " + width, async (t) => {
    const { all } = await mount(t, "tabs", {}, width);
    assert.equal(all("NativeTabs")[0].props.sidebarAdaptable, width >= 768);
    assert.deepEqual(
      all("TabLabel")
        .slice(0, 2)
        .map((label) => label.props.children),
      ["Today", "Decks"],
    );
  });
test("review owns a full-screen session while editing remains modal", async (t) => {
  const { all } = await mount(t, "root");
  const presentation = (name: string) =>
    all("Screen").find((node) => node.props.name === name).props.options.presentation;
  assert.equal(presentation("review"), "fullScreenModal");
  assert.equal(presentation("editor"), "modal");
});

test("tab stacks preserve their own titles and use large deck headers on iPad", async (t) => {
  for (const [stack, width, title] of [
    ["deckStack", 390, "Today"],
    ["deckStack", 1024, "Today"],
    ["libraryStack", 1024, "Decks"],
    ["statsStack", 390, "Statistics"],
    ["browseStack", 390, ""],
  ] as const) {
    const { all } = await mount(t, stack, {}, width);
    const options = (name: string) => all("Stack")[0].props.screenOptions({ route: { name } });
    assert.equal(options("index").title, title);
    assert.equal(options("index").headerLargeTitleEnabled, !!title);
    assert.equal(options("deck").headerLargeTitleEnabled, width === 1024);
    assert.equal(options("cards").title, "");
  }
});
test("approval errors allow an explicit retry and keep local changes visible", async (t) => {
  const status = { ...syncClient.getSnapshot(), accessDenied: true };
  t.mock.method(syncClient, "getSnapshot", () => status);
  const retry = t.mock.method(syncClient, "syncNow", () => {});
  const { press, text } = await mount(t, "notice");
  assert.match(text(), /Changes are saved here/);
  await press("Retry sync");
  assert.equal(retry.mock.callCount(), 1);
});

test("a sync revision that retires the current card keeps its answer until acknowledged", async (t) => {
  const listeners = new Set<() => void>();
  let snapshot = syncClient.getSnapshot();
  t.mock.method(syncClient, "getSnapshot", () => snapshot);
  t.mock.method(syncClient, "subscribe", (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  });
  const review = await mount(t, "review", { deck: id, name: "Rocks" });
  await review.press("Show answer");
  // Apply a collection change outside the reviewer, then publish the same
  // revision notification the sync client emits after a remote commit.
  const browser = await mount(t, "browse");
  await browser.press("Select");
  await browser.press("Basalt");
  await browser.press("1 card selected");
  await browser.press("Suspend");
  await act(async () => {
    snapshot = { ...snapshot, activeRevision: 1 };
    for (const notify of listeners) notify();
  });
  assert.match(review.text(), /Igneous/);
  assert.match(review.text(), /No cards are due after sync/);
  await review.press("Finish review");
  assert.match(review.text(), /All caught up/);
});

test("a missing audio clip can be buried without answering or creating a rating", async (t) => {
  const deck = JSON.parse(await study.submitDeck("Visual", null, null, null));
  await study.submitNote(
    JSON.stringify({
      deckID: deck,
      labels: ["Front", "Back"],
      fields: ["[sound:strata.mp3]", "Strata"],
      tags: "visual",
    }),
    null,
  );
  t.mock.method(device.module, "reviewMediaReady", async () => false);
  const review = await mount(t, "review", { deck, name: "Visual" });
  assert.match(review.text(), /Some media is unavailable/);
  assert.equal(review.all("WebView").length, 1);
  await review.press("Bury until tomorrow");
  assert.match(review.text(), /All caught up/);
  assert.doesNotMatch(review.text(), /Undo rating/);
  assert.equal((await study.matchingCards("tag:visual is:buried")).length, 1);
});
