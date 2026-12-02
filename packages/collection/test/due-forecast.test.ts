import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import { cardDistributionCommands } from "../src/native/card-distributions.ts";
import { seedDistributions } from "./fixtures/card-distributions.ts";

test("native due forecast retains backlog and long horizons and saves only its own preference", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-forecast-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  seedDistributions(path);
  {
    using core = openCollection(path);
    const { daysElapsed: today } = core.invoke<{ daysElapsed: number }>("SchedTimingToday");
    const ids = core.invoke<{ ids: string[] }>("SearchCards", { search: "" }).ids;
    const cards = ids.map((cid) => core.invoke<object>("GetCard", { cid }));
    const offsets = [-7, 0, 45, 400, -2];
    core.invoke("UpdateCards", {
      cards: cards.map((card, index) => ({
        ...card,
        ctype: 2,
        queue: index === 4 ? -2 : 2,
        interval: 10,
        due: today + offsets[index],
      })),
    });
    const api = cardDistributionCommands(core);
    const all = await api.dueForecast({ search: "" });
    assert.deepEqual(all.days, { "-7": 1, 0: 1, 45: 1, 400: 1 });
    assert.equal(all.haveBacklog, true);
    assert.equal(all.showBacklog, false);
    const scoped = await api.dueForecast({ search: "cid:" + ids[2] });
    assert.deepEqual(scoped.days, { 45: 1 });
    assert.equal(scoped.haveBacklog, false);
    const prefs = core.invoke<object>("GetGraphPreferences");
    api.setForecastBacklog({ show: true });
    assert.deepEqual(core.invoke("GetGraphPreferences"), { ...prefs, futureDueShowBacklog: true });
    assert.deepEqual((await api.dueForecast({ search: "" })).days, all.days);
  }
  using core = openCollection(path);
  assert.equal(
    (await cardDistributionCommands(core).dueForecast({ search: "" })).showBacklog,
    true,
  );
  assert.deepEqual(
    (await cardDistributionCommands(core).dueForecast({ search: "deck:missing" })).days,
    {},
  );
});

test("forecast drilldown matches native bucket membership for every queue and filtered due", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-forecast-search-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  seedDistributions(path);
  using core = openCollection(path);
  const api = cardDistributionCommands(core);
  const timing = core.invoke<{ daysElapsed: number; nextDayAt: string }>("SchedTimingToday");
  const ids = core.invoke<{ ids: string[] }>("SearchCards", { search: "" }).ids;
  const cid = ids[0];
  const card = core.invoke<object>("GetCard", { cid });
  for (const queue of [-3, -2, -1, 0, 1, 2, 3, 4]) {
    for (const ctype of [0, 1, 2, 3]) {
      for (const offset of [-2, 0, 1, 90]) {
        for (const filtered of [false, true]) {
          const due =
            queue === 1
              ? Number(timing.nextDayAt) + offset * 86400 + 60
              : timing.daysElapsed + offset;
          core.invoke("UpdateCards", {
            cards: [
              {
                ...card,
                queue,
                ctype,
                due: filtered ? -100000 : due,
                originalDeckId: filtered ? "1" : "0",
                originalDue: filtered ? due : 0,
              },
            ],
          });
          const search = "cid:" + cid;
          const graph = await api.dueForecast({ search });
          for (const [lower, upper] of [
            [-3, -1],
            [0, 0],
            [1, 90],
          ]) {
            const expected = Object.entries(graph.days)
              .filter(([day]) => Number(day) >= lower && Number(day) <= upper)
              .reduce((n, [, count]) => n + count, 0);
            const query = api.forecastCardSearch({ search, lower, upper });
            const actual = core.invoke<{ ids: string[] }>("SearchCards", { search: query }).ids;
            assert.deepEqual(
              actual,
              expected ? [cid] : [],
              JSON.stringify({ queue, ctype, offset, filtered, lower, upper }),
            );
          }
        }
      }
    }
  }
  assert.throws(() => api.forecastCardSearch({ search: "", lower: 2, upper: 1 }), /valid forecast/);
});
