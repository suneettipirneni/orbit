import { mount, card, id, study } from "./mobile-host.js";
import { device } from "./platform.js";
import { act } from "react-test-renderer";
import test from "node:test";
import assert from "node:assert/strict";

test("a saved set filters the browser, can be deleted without deleting cards", async (t) => {
  const { text, press, change } = await mount(t, "browse");
  await press("Study sets");
  await press("Select cards");
  await press("Basalt");
  await press("1 card selected");
  await change("Set name", "Revision");
  await press("Save set");
  await press("Study sets");
  await press("Revision");
  await press("Browse 1 card");
  assert.match(text(), /Clear study set filter/);
  await press("Clear study set filter");
  await press("Study sets");
  await press("Revision");
  await press("Delete set");
  assert.equal(device.alerts.at(-1)[0], "Delete this set?");
  await act(async () =>
    device.alerts
      .at(-1)[2]
      .find((action) => action.text === "Delete")
      .onPress(),
  );
  assert.deepEqual(await study.matchingCards("Basalt"), [card]);
  await press("Study sets");
  assert.doesNotMatch(text(), /Revision/);
  assert.match(text(), /Study across decks/);
});
test("an incoming patch previews state changes before updating the collection", async (t) => {
  const { text, press } = await mount(t, "browse");
  await press("Select");
  await press("Basalt");
  await press("1 card selected");
  await press("Share for study");
  device.fileText = device.written;
  await press("Suspend");
  assert.deepEqual(await study.matchingCards("is:suspended"), [card]);
  device.document = { canceled: false, assets: [{ name: "Replay.ankipatch", uri: "cache/patch" }] };
  t.after(() => delete device.document);
  await press("Study sets");
  await press("Open study set");
  assert.match(text(), /Save the full set/);
  assert.deepEqual(await study.matchingCards("is:suspended"), [card]);
  await press("Unsuspend 1");
  assert.deepEqual(await study.matchingCards("is:suspended"), []);
});
test("a dirty editor requires explicit discard", async (t) => {
  const { change, press } = await mount(t, "editor", { card });
  await change("Front", "unsaved");
  await press("Cancel");
  assert.equal(device.alerts.at(-1)[0], "Discard changes?");
  assert.deepEqual(device.routes, []);
  await act(async () =>
    device.alerts
      .at(-1)[2]
      .find((option) => option.text === "Discard")
      .onPress(),
  );
  assert.deepEqual(device.routes, ["back"]);
  assert.deepEqual(await study.matchingCards("Basalt"), [card]);
});
test("a canceled or short swipe leaves the answer visible and a complete swipe rates once", async (t) => {
  const review = await mount(t, "review", { deck: id, name: "Rocks" });
  await review.press("Show answer");
  const gestures = review
    .all("GestureDetector")
    .map((node) => node.props.gesture)
    .filter((gesture) => gesture.enabled);
  assert.equal(gestures.length, 1);
  async function swipe(translationX: number, canceled: boolean) {
    await act(async () => {
      gestures[0].onBegin({ absoluteX: 10, absoluteY: 10 });
      const event = {
        absoluteX: 10 + translationX,
        absoluteY: 10,
        velocityX: 0,
        velocityY: 0,
        canceled,
      };
      gestures[0].onUpdate(event);
      gestures[0].onDeactivate(event);
    });
  }
  await swipe(150, true);
  await swipe(15, false);
  assert.match(review.text(), /Igneous/);
  assert.match(review.text(), /0 reviewed/);
  await swipe(150, false);
  assert.match(review.text(), /1 reviewed/);
  await review.press("Undo rating");
  assert.match(review.text(), /0 reviewed/);
});
test("a final easy rating appears in statistics and the card’s review history", async (t) => {
  await mount(t, "library");
  const review = await mount(t, "review", { deck: id, name: "Rocks" }, 700);
  await review.press("Show answer");
  await review.press("Easy");
  assert.match(review.text(), /All caught up/);
  await review.press("Done");
  const detail = await mount(t, "detail", { id: card });
  assert.match(detail.text(), /Review history\|1.*easy/);
  await act(async () => device.changed({ tables: ["cards", "revlog"] }));
  const stats = await mount(t, "statistics");
  assert.match(stats.text(), /Active days\|1 of 7/);
  assert.match(stats.text(), /easy\|1\|100%/);
});

test("a stale deck rename requires comparison and a cover edit preserves the name", async (t) => {
  const editor = await mount(t, "deck", { id, path: "Old name" });
  await editor.change("Deck name", "Mineralogy");
  await editor.press("Save deck");
  assert.match(editor.text(), /Fieldwork::Rocks/);
  assert.deepEqual(device.routes, []);
  await editor.press("Use saved version");
  assert.equal(editor.all("TextInput")[0].props.value, "Fieldwork::Rocks");
  await editor.press("Cancel");
  const cover = await mount(t, "deck", { id, path: "Old name", cover: "1" });
  await cover.press("Shuffle cover");
  await cover.press("Save cover");
  assert.deepEqual(device.routes, ["back"]);
  assert.deepEqual(await study.matchingCards("deck:Fieldwork::Rocks"), [card]);
});
