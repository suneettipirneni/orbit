import { mount, id, study, card } from "./mobile-host.js";
import { device } from "./platform.js";
import { act } from "react-test-renderer";
import test from "node:test";
import assert from "node:assert/strict";

test("library search, schedule choice and cleanup of temporary imports", async (t) => {
  const { all, text, press } = await mount(t, "deckLibrary");
  await press("List");
  const search = all("SearchBar")[0].props;
  await act(async () => search.onChangeText({ nativeEvent: { text: "absent" } }));
  assert.match(text(), /No matching decks/);
  await act(async () => search.onCancelButtonPress());
  await press("Available today");
  assert.match(text(), /Fieldwork/);
  await press("All decks");
  const input = { uri: "cache/sample", name: "sample.zip" };
  device.document = { canceled: false, assets: [input] };
  t.after(() => delete device.document);
  await press("Import deck");
  assert.equal(device.alerts.at(-1)[0], "Choose a deck package");
  assert.equal(device.deleted, input.uri);
  input.name = "Sample.apkg";
  const imports = [];
  device.module.importDeck = async (...args) => {
    imports.push(args);
    return JSON.stringify({ added: 2, skipped: 1 });
  };
  await press("Import deck");
  await act(async () =>
    device.alerts
      .at(-1)[2]
      .find((option) => option.text === "Start fresh")
      .onPress(),
  );
  assert.deepEqual(imports, [[input.uri, false]]);
  assert.equal(device.alerts.at(-1)[0], "Import complete");
});

test("cover picker supports colors, symbols and lettering in addition to designs", async (t) => {
  const { all, change, press } = await mount(t, "deck", { id, path: "Fieldwork::Rocks" });
  for (const index of [1, 2, 3, 0]) {
    await act(async () => all("Picker")[0].props.onSelectionChange(index));
    const option = all("Pressable").find(
      (node) => node.props.accessibilityLabel && node.props.onPress,
    );
    assert.ok(option);
    await press(option.props.accessibilityLabel);
  }
  await change("Deck name", "Fieldwork::Other");
  await press("Cancel");
  assert.deepEqual(device.routes, ["back"]);
});

test("forecast and activity switch between daily and weekly chart totals", async (t) => {
  const { all, press, text } = await mount(t, "statistics", { view: "forecast" });
  assert.match(text(), /Upcoming reviews/);
  const day = () => all("Pressable").find((p) => p.props.accessibilityHint === "Show day totals");
  await press(day().props.accessibilityLabel);
  const selected = all("Pressable").find((p) => p.props.accessibilityHint === "Show week totals");
  assert.ok(selected);
  await press(selected.props.accessibilityLabel);
  await act(async () => all("Picker")[0].props.onSelectionChange(1));
  assert.match(text(), /Review activity/);
  await press(day().props.accessibilityLabel);
  const queue = all("View")
    .filter((el) => el.props.onLayout)
    .at(-1);
  await act(async () => queue.props.onLayout({ nativeEvent: { layout: { width: 880 } } }));
  assert.match(text(), /Learning/);
});

test("suspending a selection can be undone and is recorded in history", async (t) => {
  const { press, text } = await mount(t, "browse");
  await press("Select");
  await press("Basalt");
  await press("1 card selected");
  await press("Suspend");
  assert.deepEqual(await study.matchingCards("is:suspended"), [card]);
  await act(async () =>
    device.alerts
      .at(-1)[2]
      .find((row) => row.text === "Undo")
      .onPress(),
  );
  assert.deepEqual(await study.matchingCards("is:suspended"), []);
  await press("Study sets");
  await press("Time Machine");
  await press("All events");
  assert.match(text(), /Undo/);
});
test("editing a note refreshes its searchable fields", async (t) => {
  const { change, press } = await mount(t, "editor", { card });
  await change("Back", "Volcanic");
  await press("Save note");
  assert.deepEqual(await study.matchingCards("Volcanic"), [card]);
});
test("a canceled deletion keeps the note and confirmation removes it", async (t) => {
  let answer = "Cancel";
  device.respond = (buttons) => buttons?.find((b) => b.text === answer)?.onPress();
  t.after(() => delete device.respond);
  const { press } = await mount(t, "detail", { id: card });
  await press("Delete note");
  assert.deepEqual(await study.matchingCards("Basalt"), [card]);
  answer = "Delete";
  await press("Delete note");
  assert.deepEqual(await study.matchingCards("Basalt"), []);
  assert.deepEqual(device.routes, ["back"]);
  await act(async () => device.changed({ tables: ["cards", "notes"] }));
  const library = await mount(t, "deckLibrary");
  assert.match(library.text(), /Start your collection/);
  await library.press("Try a sample deck");
  assert.ok((await study.matchingCards("deck:Astronomy")).length > 0);
});
test("a restored field is bound to the comparison version the user saw", async (t) => {
  const entry = {
    id: "note1",
    cursor: 3,
    version: "v1",
    kind: "note",
    subject: "42",
    canRestore: true,
    tables: ["notes"],
    fields: [{ name: "Front", base: "old", current: "current draft", retained: "retained draft" }],
  };
  let decision;
  device.module.orbitJournal = async (request) => {
    const input = JSON.parse(request);
    if (input.action === "inspectConflicts")
      return JSON.stringify({
        entries: decision ? [] : [entry],
        total: decision ? 0 : 1,
        next: null,
      });
    decision = input;
    return JSON.stringify({ remaining: 0, pending: 0, changed: ["notes"] });
  };
  const { text, press } = await mount(t, "conflicts");
  assert.match(text(), /current draft.*retained draft/);
  await press("Restore retained");
  assert.deepEqual(decision, {
    action: "resolveConflict",
    id: entry.id,
    version: entry.version,
    choice: "restore",
  });
  assert.match(text(), /All changes reviewed/);
});

test("expanded history separates changes to a field from the whole card", async (t) => {
  const ref = { note_guid: "test", card_ord: 0 };
  const events = Array.from({ length: 8 }, (_, i) => ({
    ref,
    field: i === 0 ? "State" : "Reviews",
    title: "Shale",
    before: String(i),
    after: String(i + 1),
    time: Date.now() - (9 - i) * 60000,
    source: "source-" + i,
  }));
  const { text, press, all } = await mount(t, "timeline", {}, 390, {
    events,
    sets: [],
    review: () => {},
    clear: () => {},
  });
  await press("Show history for Shale");
  assert.match(text(), /This change/);
  await press("Whole card · 8");
  await press("Show next 3 events");
  assert.match(text(), /source-6/);
  await press("This change");
  await press("Hide history for Shale");
  assert.doesNotMatch(text(), /Whole card/);
  const query = async (value: string) => {
    await act(async () =>
      all("NativeSearch")[0].props.onSearch({
        nativeEvent: {
          event: "submit",
          text: value,
          tokens: [],
          start: value.length,
          end: value.length,
          revision: 1,
        },
      }),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 180));
    });
  };
  await query("tag:missing");
  assert.match(text(), /No matching changes/);
  await query("Shale");
  assert.match(text(), /Shale/);
});
