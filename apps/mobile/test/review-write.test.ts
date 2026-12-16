import { deepEqual, equal } from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { homeQuery, type Deck } from "@orbit/study-sync/home";
import { createSyncClient } from "@orbit/sync-client";
import { reviewWrite } from "../src/review-write.ts";

test("Home follows offline grades, undo and peer commits while covered", async (t) => {
  let commit!: (names: readonly string[]) => void;
  const client = createSyncClient({
    subscribeTables(listener) {
      commit = listener;
      return () => {};
    },
  });
  t.after(() => client.dispose());
  let available = 3;
  let clocks = 0;
  const deck: Deck = {
    deckId: "1",
    name: "Science",
    children: [],
    newCount: 0,
    learnCount: 0,
    reviewCount: 3,
    totalIncludingChildren: 3,
    filtered: false,
  };
  const library = client.preload(
    homeQuery({
      async decks() {
        return [{ ...deck, reviewCount: available }];
      },
      async preferences() {
        return { orbitDeckCovers: {}, flagLabels: {}, savedFilters: {} };
      },
      async timing() {
        clocks++;
        return { today: 10, cutoff: 1800000000 };
      },
      async reviews(boundaries) {
        equal(boundaries.length, 8);
        return boundaries
          .slice(1)
          .map((_, i) => ({ ratings: [0, 0, i === 6 ? 3 - available : 0, 0], milliseconds: 0 }));
      },
      async forecast() {
        return [[2, 3 - available]];
      },
    }),
  );
  await library.ready;
  const values = () => {
    const home = library.getSnapshot()!;
    return [home.decks[0].reviewCount, home.days[6].ratings[2], home.forecast[2]];
  };
  deepEqual(values(), [3, 0, 0]);
  await client.mutate(
    () => {
      available--;
      commit(["revlog", "cards"]);
    },
    undefined,
    reviewWrite,
  );
  await setImmediate();
  deepEqual(values(), [2, 1, 1]);
  equal(clocks, 2);
  available++;
  commit(["cards", "revlog"]);
  await setImmediate();
  deepEqual(values(), [3, 0, 0]);
  available--;
  commit(["collection"]);
  await setImmediate();
  deepEqual(values(), [2, 1, 1]);
  commit(["orbit_sets"]);
  await setImmediate();
  equal(clocks, 4);
});
