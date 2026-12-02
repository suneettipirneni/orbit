import assert from "node:assert/strict";
import test from "node:test";
import {
  forecastSeries,
  type Forecast,
} from "../../web/src/components/statistics/forecast/series.ts";
const data = (days: Forecast["days"]): Forecast => ({
  days,
  showBacklog: false,
  haveBacklog: Object.keys(days).some((day) => Number(day) < 0),
  dailyLoad: 0,
});
test("forecast preserves inclusive range edges and excludes later cards", () => {
  const source = data({ "-1": 2, 0: 3, 31: 5, 32: 7, 90: 11, 91: 13, 365: 17, 366: 19 });
  for (const [range, expected] of [
    [31, 8],
    [90, 26],
    [365, 56],
    [0, 75],
  ]) {
    assert.equal(forecastSeries(source, range, false).total, expected);
    assert.equal(forecastSeries(source, range, true).total, expected + 2);
  }
});
test("forecast handles empty, overdue-only and single-day scopes without invalid totals", () => {
  const scopes: Forecast["days"][] = [{}, { "-400": 2 }, { 0: 4 }, { 1: 8 }, { 400: 16 }];
  for (const days of scopes) {
    for (const range of [31, 90, 365, 0])
      for (const backlog of [true, false]) {
        const result = forecastSeries(data(days), range, backlog);
        assert.ok(result.bars.length <= 141, "D3's 70 desired ticks are approximate");
        assert.ok(Number.isFinite(result.average));
        const expected = Object.entries(days)
          .filter(([day]) => (backlog || Number(day) >= 0) && (!range || Number(day) <= range))
          .reduce((sum, [, count]) => sum + count, 0);
        assert.equal(result.total, expected);
      }
  }
});
test("very wide forecasts keep every included card in exactly one bounded bin", () => {
  const days = { "-1000000": 1, "-1": 2, 0: 3, 31: 4, 365: 5, 1000000: 6 };
  const result = forecastSeries(data(days), 0, true);
  assert.equal(result.total, 21);
  assert.ok(result.bars.length <= 141);
  for (const [day, count] of Object.entries(days)) {
    const matching = result.bars.filter(
      (bar) => Number(day) >= bar.lower && Number(day) <= bar.upper,
    );
    assert.equal(matching.length, 1);
    assert.ok(matching[0].values[0] >= count);
  }
});

test("forecast uses Anki's D3 tick boundaries and inclusive last bin", () => {
  const report = forecastSeries(data({ 0: 2, 4: 3, 5: 7, 364: 11, 365: 13 }), 365, false);
  assert.equal(report.bars.length, 74);
  assert.deepEqual(report.bars[0], { lower: 0, upper: 4, label: "Days 0–4", values: [5] });
  assert.deepEqual(report.bars[1], { lower: 5, upper: 9, label: "Days 5–9", values: [7] });
  assert.deepEqual(report.bars.at(-2), {
    lower: 360,
    upper: 364,
    label: "Days 360–364",
    values: [11],
  });
  assert.deepEqual(report.bars.at(-1), { lower: 365, upper: 365, label: "Day 365", values: [13] });
  const backlog = forecastSeries(data({ "-3": 2, 400: 7 }), 0, true);
  assert.deepEqual(backlog.bars[0], { lower: -3, upper: -1, label: "Days -3–-1", values: [2] });
  assert.equal(backlog.bars.at(-1)?.upper, 400);
  const futureOnly = forecastSeries(data({ 50: 8, 60: 12 }), 0, true);
  assert.equal(futureOnly.bars[0].lower, 50, "backlog mode uses the actual source extent");
  assert.equal(futureOnly.average, 2);
});
