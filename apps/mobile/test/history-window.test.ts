import assert from "node:assert/strict";
import test from "node:test";
import { filterHistory, historyPeriod, type HistoricalChange } from "../src/history-window.ts";

const ref = { note_guid: "note", card_ord: 0 };
const event: HistoricalChange = {
  ref,
  field: "State",
  before: "Active",
  after: "Suspended",
  source: "Browser",
  time: 1,
};
const options = { until: 24, duration: 24, setName: "", type: "All", net: true, query: "" };

test("net history drops reversals but retains all steps for drill-down", () => {
  const reversal = { ...event, time: 2, before: event.after, after: event.before };
  const history = [event, reversal];
  const net = historyPeriod(history, options);
  assert.equal(net.rows.length, 0);
  assert.deepEqual([...net.activity.values()], [history]);
  const events = historyPeriod(history, { ...options, net: false });
  assert.deepEqual(filterHistory(events, options).visible, [reversal, event]);
  assert.deepEqual(filterHistory(events, options).refs, [ref]);
  assert.deepEqual(history, [event, reversal]);
});

test("a bucket narrows the list while the histogram keeps the full window", () => {
  const last = { ...event, time: 24 };
  const window = historyPeriod([{ ...event, time: -1 }, event, last, { ...event, time: 25 }], {
    ...options,
    bucket: 23,
  });
  assert.deepEqual(filterHistory(window, options).visible, [last]);
  assert.equal(window.bins[1], 1);
  assert.equal(window.bins[23], 1);
  assert.equal(
    window.bins.reduce((a, b) => a + b),
    2,
  );
  assert.deepEqual([window.start, window.end], [23, 24]);
});

test("changing a history filter preserves the period and uses net step counts", () => {
  const other = { ...event, ref: { ...ref, card_ord: 1 }, time: 2 };
  const last = { ...event, time: 3 };
  const period = historyPeriod([event, other, last], options);
  const query = { ...options, query: "steps>1" };
  assert.deepEqual(filterHistory(period, query).visible, []);
  assert.deepEqual(filterHistory(period, { ...query, matches: (_, steps) => steps > 1 }).visible, [
    last,
  ]);
  assert.deepEqual(filterHistory(period, { ...options, type: "Unsuspended" }).refs, []);
  assert.deepEqual(filterHistory(period, options).refs, [ref, other.ref]);
  assert.deepEqual(period.rows, [other, last]);
});
