import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { cardDistributionCommands } from "../src/native/card-distributions.ts";
import { seedDistributions } from "./fixtures/card-distributions.ts";

test("card distributions include inactive and mixed-scheduler cards within the deck scope", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-distributions-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  seedDistributions(path);
  {
    using core = openCollection(path);
    const api = cardDistributionCommands(core);
    const all = await api.cardDistributions({ search: "" });
    assert.deepEqual(all.cardCounts.excludingInactive, {
      newCards: 2,
      learn: 0,
      relearn: 0,
      young: 0,
      mature: 1,
      suspended: 1,
      buried: 1,
    });
    assert.equal(all.cardCounts.includingInactive.newCards, 3);
    const scoped = await api.cardDistributions({ search: 'deck:"Natural history"' });
    assert.equal(scoped.cardCounts.includingInactive.young, 1);
    assert.equal(scoped.cardCounts.includingInactive.newCards, 0);
    assert.deepEqual(scoped.intervals, { 20: 1, 21: 1 });
    assert.deepEqual(scoped.ease, { 250: 1 });
    assert.deepEqual(scoped.stability, { 21: 1 });
    for (const histogram of [scoped.difficulty, scoped.retrievability])
      assert.equal(
        Object.values(histogram).reduce((a, b) => a + b, 0),
        1,
      );
    assert.equal(scoped.separateInactive, true);
    const prefs = core.invoke<object>("GetGraphPreferences");
    api.setGraphInactivePreference({ separate: false });
    assert.deepEqual(core.invoke("GetGraphPreferences"), {
      ...prefs,
      cardCountsSeparateInactive: false,
    });
  }
  using reopened = openCollection(path);
  const empty = await cardDistributionCommands(reopened).cardDistributions({
    search: "deck:missing",
  });
  assert.equal(empty.separateInactive, false);
  assert.deepEqual(empty.intervals, {});
});

test("range searches match native graph membership at scheduler boundaries", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-graph-search-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  seedDistributions(path);
  using core = openCollection(path);
  const api = cardDistributionCommands(core);
  const find = (search: string) =>
    core.invoke<{ ids: string[] }>("SearchCards", { search }).ids.sort();
  const ids = find("");
  const cards = ids.map((cid) => core.invoke<{ id: string }>("GetCard", { cid }));
  const now = Math.floor(Date.now() / 1000);
  core.invoke("UpdateCards", {
    cards: [
      { ...cards[0], ctype: 2, queue: -1, interval: 21, easeFactor: 2500 },
      {
        ...cards[1],
        ctype: 3,
        queue: 1,
        due: now + 60,
        easeFactor: 2500,
        memoryState: { stability: 0.5, difficulty: 2.8 },
      },
      {
        ...cards[2],
        ctype: 0,
        queue: 0,
        due: 5,
        memoryState: { stability: 2, difficulty: 10 },
        lastReviewTimeSecs: now,
      },
      {
        ...cards[3],
        ctype: 2,
        queue: 2,
        due: 10,
        interval: 90,
        memoryState: { stability: 3, difficulty: 4.6 },
      },
      {
        ...cards[4],
        ctype: 1,
        queue: 1,
        due: now - 100000,
        memoryState: { stability: 0.2, difficulty: 8.2 },
      },
    ],
  });
  const metrics = ["ease", "difficulty", "retrievability"] as const;
  const single = new Map(
    await Promise.all(
      ids.map(async (id) => [id, await api.cardDistributions({ search: "cid:" + id })] as const),
    ),
  );
  for (const search of ["", 'deck:"Natural history"']) {
    const scoped = find(search);
    for (const metric of metrics) {
      const bins = metric === "ease" ? [0, 150, 200, 250, 300] : [0, 20, 40, 60, 80];
      for (const [index, lower] of bins.entries()) {
        const upper = bins[index + 1];
        const expected = scoped.filter((id) =>
          Object.keys(single.get(id)![metric]).some(
            (val) => +val >= lower && (upper === undefined || +val < upper),
          ),
        );
        const query = api.distributionCardSearch({ search, metric, lower, upper });
        assert.deepEqual(find(query), expected, [metric, lower, search, query].join(" "));
      }
    }
  }
});
