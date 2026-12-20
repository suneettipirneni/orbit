import { mount, id, card, study } from "./mobile-host.js";
import { device } from "./platform.js";
import { act } from "react-test-renderer";
import assert from "node:assert/strict";
import test from "node:test";

test("library expands a parent and opens the deck actions", async (t) => {
  const { press, text } = await mount(t, "deckLibrary");
  await press("List");
  assert.match(text(), /Fieldwork/);
  await press("Fieldwork subdecks");
  assert.match(text(), /Rocks/);
  for (const label of ["Add note", "New deck", "Import deck", "Orbit Sync"]) await press(label);
  assert.deepEqual(device.routes, ["/editor", "/deck-name", "/orbit-sync"]);
});
test("tablet library starts in the deck list", async (t) => {
  const { text, press } = await mount(t, "deckLibrary", {}, 1024);
  assert.match(text(), /All decks/);
  await press("Study now");
  assert.equal(device.routes[0].pathname, "/review");
  assert.equal(device.routes[0].params.name, "Fieldwork");
  const { firstTurn } = await import("../src/collection.ts");
  const { deck, session } = device.routes[0].params;
  assert.ok(await firstTurn(deck, session));
});
for (const width of [390, 1024])
  test("browse filters and selects new cards at " + width, async (t) => {
    const { press, text } = await mount(t, "browse", {}, width);
    assert.match(text(), /Basalt/);
    await press("Due");
    assert.doesNotMatch(text(), /Basalt/);
    await press("New");
    assert.match(text(), /Basalt/);
    await press("Select");
    await press("Basalt");
    assert.match(text(), /1 card selected/);
    await press("Done");
    assert.doesNotMatch(text(), /card selected/);
  });
test("card inspector switches sides and opens the note", async (t) => {
  const { all, text, press } = await mount(t, "detail", { id: card });
  assert.match(text(), /No recorded reviews/);
  for (const side of ["Back", "Fields"]) {
    await act(async () => all("Picker")[0].props.onSelectionChange(side));
    assert.match(text(), /Igneous/);
  }
  await press("Edit note");
  assert.deepEqual(device.routes, [{ pathname: "/editor", params: { card } }]);
});
test("iPhone landscape puts reveal and ratings on the side and preserves the answer on rotation", async (t) => {
  const height = device.height;
  t.after(() => {
    device.height = height;
  });
  device.height = 320;
  const { all, resize, text } = await mount(t, "review", { deck: id, name: "Rocks" }, 667);
  const button = all("Button").find((item) =>
    item.findAllByType("Image").some((image) => image.props.systemName === "eye.fill"),
  );
  assert.ok(button);
  const controls = () => all("Host").find((host) => host.findAllByType("Button").length);
  assert.equal(controls().props.style.flex, 1);
  assert.equal(all("Gauge").length, 0);
  const tap = all("GestureDetector").find((node) => node.props.gesture.enabled)?.props.gesture;
  assert.ok(tap?.onActivate);
  await act(async () => tap.onActivate());
  assert.match(text(), /Igneous/);
  const ratings = () => all("Button").filter((item) => item.findAllByType("Image").length);
  assert.equal(ratings().length, 4);
  assert.equal(ratings()[0].parent.type, "VStack");
  assert.equal(controls().props.style.flex, 1);
  await resize(390, height);
  assert.equal(all("Gauge").length, 1);
  assert.equal(ratings()[0].parent.type, "HStack");
  assert.match(text(), /Good/);
});

test("compact review keeps four icon ratings with accessible grades and intervals", async (t) => {
  const { all, press } = await mount(t, "review", { deck: id, name: "Rocks" }, 320);
  await press("Show answer");
  const ratings = all("Button").filter((button) => button.findAllByType("Image").length);
  assert.equal(ratings.length, 4);
  for (const [i, grade] of ["Again", "Hard", "Good", "Easy"].entries()) {
    const button = ratings[i];
    assert.equal(button.findAllByType("Text").length, 0);
    const label = button.props.modifiers.find((modifier) => modifier.name === "accessibilityLabel");
    assert.match(label.args[0], new RegExp("^" + grade + ", .+"));
  }
});

test("review reveals, grades and undoes", async (t) => {
  const { text, press } = await mount(t, "review", { deck: id, name: "Rocks" });
  assert.doesNotMatch(text(), /Igneous/);
  await press("Show answer");
  assert.match(text(), /Igneous/);
  await press("Good");
  assert.match(text(), /1 reviewed/);
  await press("Undo rating");
  assert.match(text(), /0 reviewed/);
  const browser = await mount(t, "browse");
  await browser.press("Study sets");
  await browser.press("Time Machine");
  await browser.press("All events");
  assert.match(browser.text(), /Undo/);
  await browser.press("Net changes");
  assert.match(text(), /Basalt/);
});
test("statistics opens study for the selected deck", async (t) => {
  const { text, press } = await mount(t, "statistics");
  assert.match(text(), /Forecast/);
  await press("Study Fieldwork");
  assert.equal(device.routes[0].pathname, "/review");
  assert.match(text(), /1 card available/);
});
test("sync can cancel scanning before pairing", async (t) => {
  const { text, press } = await mount(t, "sync");
  await press("Scan QR code");
  assert.match(text(), /camera access/);
  await press("Cancel");
  assert.match(text(), /Sync your collection/);
});
test("new note persists fields and tags", async (t) => {
  const { change, press } = await mount(t, "editor", { deck: id });
  await change("Question", "Marble");
  await change("Answer", "Metamorphic");
  await change("Separate tags with spaces", "marble");
  await press("Save note");
  assert.equal((await study.matchingCards("tag:marble")).length, 1);
});
test("deck creation saves after changing its cover", async (t) => {
  const { change, press } = await mount(t, "deck");
  await change("Deck name", "Geography");
  await press("Shuffle cover");
  await press("Restore default cover");
  await press("Create deck");
  assert.deepEqual(device.routes, ["back"]);
});
test("saving a selection records membership history and exports a reusable patch", async (t) => {
  const { press, change, text, all } = await mount(t, "browse");
  await press("Select");
  await press("Basalt");
  await press("1 card selected");
  assert.match(text(), /Active · Card 1/);
  await change("Set name", "Minerals");
  await press("Export states");
  assert.match(device.shared, /Minerals.ankipatch$/);
  assert.equal(device.deleted, device.shared);
  await press("Save set");
  await press("Study sets");
  assert.match(text(), /Minerals\|1 card/);
  await press("Time Machine");
  assert.match(text(), /Set · Minerals · Absent → Included/);
  await press("Dates");
  assert.equal(all("DatePicker").length, 2);
  await press("7 days");
  await act(async () => all("Picker")[0].props.onSelectionChange("Minerals"));
  await press("All events");
  await press("Net changes");
  await press("Clear history…");
  assert.equal(device.alerts.at(-1)[0], "Clear Time Machine?");
  await press("Review 1 card");
  assert.match(text(), /1 card · 1 selected/);
  const { pickPatch } = await import("../src/study-set-review.ts");
  device.fileText = device.written;
  device.document = { canceled: false, assets: [{ name: "Minerals.ankipatch", uri: "inbox" }] };
  t.after(() => delete device.document);
  const patch = await pickPatch();
  assert.equal(patch?.rows.length, 1);
  assert.equal(device.deleted, "inbox");
});
test("note type examples show a real card and return to the catalog", async (t) => {
  const { press, text } = await mount(t, "browse");
  await press("Note types & templates");
  assert.match(text(), /Image Occlusion/);
  await press("Basic");
  assert.match(text(), /Basic · Card 1/);
  await press("Back");
  assert.match(text(), /Cloze/);
});
test("wide library opens a nested deck and returns to Today", async (t) => {
  const { text, press } = await mount(t, "deckLibrary", {}, 700);
  await press("Fieldwork › Rocks");
  assert.match(text(), /Recently added/);
  await press("Today");
  assert.match(text(), /Study queue/);
});
test("wide browser waits for a measured sidebar before loading card detail", async (t) => {
  const { text, all } = await mount(t, "browse", {}, 700);
  assert.match(text(), /Loading cards/);
  await act(async () =>
    all("View")
      .find((el) => el.props.onLayout)
      .props.onLayout({ nativeEvent: { layout: { width: 350 } } }),
  );
  assert.match(text(), /Basalt/);
  assert.match(text(), /Review history/);
});
test("deck details route edits and browse to the selected deck", async (t) => {
  const { text, press } = await mount(t, "deckDetail", { id });
  assert.match(text(), /Rocks/);
  await press("Edit deck");
  await press("New subdeck");
  await press("Browse cards");
  assert.equal(device.routes[0].params.id, id);
  assert.equal(device.routes[1].params.path, "Fieldwork::Rocks::");
  assert.equal(device.routes[2].params.deck, id);
});
test("tablet dashboard shows progress and forecast", async (t) => {
  const { text } = await mount(t, "library", {}, 1024);
  assert.match(text(), /Study progress/);
  assert.match(text(), /Upcoming reviews/);
});
test("native search suggests tags and remembers submitted queries", async (t) => {
  const { all, text, press } = await mount(t, "browse");
  const search = (event: string, text: string) =>
    act(async () =>
      all("NativeSearch")[0].props.onSearch({
        nativeEvent: { event, text, tokens: [], start: text.length, end: text.length, revision: 1 },
      }),
    );
  await search("focus", "");
  await search("change", "tag:");
  assert.match(text(), /field::sample/);
  await search("submit", "tag:field");
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 130));
  });
  assert.match(text(), /1 card\|Basalt/);
  await search("change", "");
  await search("focus", "");
  assert.match(text(), /tag:field/);
  await press("Recent search, tag:field");
  const input = () => all("NativeSearch")[0].props;
  assert.deepEqual(input().value.tokens, ["tag:field"]);
  async function selectToken() {
    await act(async () => input().onSearch({ nativeEvent: { event: "focus", start: 0, end: 1 } }));
  }
  await selectToken();
  await press("Edit filter");
  assert.equal(input().value.text, "tag:field");
  await search("change", "tag:nonexistent");
  assert.match(text(), /No matching names/);
  await search("change", "tag:");
  await press("field::sample");
  assert.equal(input().value.tokens.length, 1);
  await selectToken();
  await press("Remove filter");
  assert.deepEqual(input().value.tokens, []);
  await press("Clear recent searches");
  assert.doesNotMatch(text(), /tag:field/);
});

test("unpaired inspector has no pending comparisons", async (t) => {
  const { text, press } = await mount(t, "conflicts", { card });
  assert.match(text(), /All changes reviewed/);
  await press("Done");
  assert.deepEqual(device.routes, ["back"]);
});
test("attachment history shares a disposable copy and reports missing versions", async (t) => {
  Object.assign(device.module, {
    orbitMediaJournal: async () =>
      JSON.stringify({
        entries: [{ cursor: 5, name: "diagram.png", previous: "old", incoming: "new" }],
        next: null,
      }),
    exportMediaConflict: async (cursor: number, digest: string) => {
      assert.equal(cursor, 5);
      if (digest === "new") throw Error("not available");
      return "cache/diagram.png";
    },
  });
  const { text, press } = await mount(t, "attachments");
  assert.match(text(), /diagram.png/);
  await press("Share earlier version");
  assert.equal(device.shared, "cache/diagram.png");
  assert.equal(device.deleted, device.shared);
  await press("Share later version");
  assert.match(text(), /Couldn’t share/);
});
test("device approval keeps the challenge until the account is ready", async (t) => {
  const challenge = { user_code: "ABCD2345", device_code: "test" };
  const replies = [
    challenge,
    challenge,
    { error: "authorization_pending" },
    { access_token: "test" },
    { email: "study@example.org", canProvision: false },
  ];
  t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()));
  const { text, press } = await mount(t, "sync");
  await press("Sign in");
  assert.match(text(), /ABCD2345/);
  await press("Start over");
  await press("Sign in");
  await press("Open Safari");
  assert.match(device.routes[0], /#desktop$/);
  await press("I approved this device");
  assert.match(text(), /Finish approval/);
  await press("I approved this device");
  assert.match(text(), /study@example.org/);
  assert.doesNotMatch(text(), /ABCD2345/);
});
