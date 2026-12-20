import { testCollection } from "./fixtures/collection.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { filteredDeckConfig } from "../src/filtered-sample-config.ts";
import { filteredCommands } from "../src/native/decks/filtered.ts";
import { libraryCommands } from "../src/native/library.ts";
import { setConfig } from "../src/native/config.ts";

test("ordinary and filtered decks share name checks, including Anki's case folding", async (t) => {
  const { core } = await testCollection(t);
  const library = libraryCommands(core, "Test");
  const filters = filteredCommands(core);
  const { draft } = filters.filteredOptions({ deckId: 0 });
  library.createDeck({ name: "  Science::Earth  " });
  for (const name of ["", "A:: ::B", "A::", "🌍".repeat(257), "science::earth"]) {
    const reason = name === "science::earth" ? /already exists/ : /valid deck name/;
    assert.throws(() => library.createDeck({ name }), reason);
    assert.throws(() => filteredDeckConfig(core, { ...draft, name }), reason);
  }
  const { id } = filters.buildFilter({ ...draft, name: "  Practice  ", allowEmpty: true });
  const edit = filters.filteredOptions({ deckId: id }).draft;
  assert.equal(filteredDeckConfig(core, edit).name, "Practice");
  assert.throws(() => filteredDeckConfig(core, { ...edit, name: "Science" }), /already exists/);
});

test("filtered deck options and draft validation agree when FSRS changes", async (t) => {
  const { core } = await testCollection(t);
  const filters = filteredCommands(core);
  for (const enabled of [true, false]) {
    setConfig(core, "fsrs", enabled);
    const { draft, orders } = filters.filteredOptions({ deckId: 0 });
    for (const order of [8, 9]) {
      assert.equal(
        orders.some(({ id }) => id === order),
        enabled,
      );
      const validate = () =>
        filteredDeckConfig(core, {
          ...draft,
          name: "Review",
          terms: [{ search: "", limit: 10, order }],
        });
      if (enabled) assert.doesNotThrow(validate);
      else assert.throws(validate, /available sort order/);
    }
  }
});
