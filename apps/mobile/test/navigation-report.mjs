// Pass the two fresh JSON files from the same iPhone simulator run.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { visits, calls } = read(process.argv[2]);
const events = read(process.argv[3]);
const selections = events.filter(([kind]) => kind === "selection");
const native = events.filter(([kind]) => kind === "native");
const writes = events.filter(([kind]) => kind === "apply");
const frames = events.filter(([kind]) => kind === "frame");
assert.equal(visits.length, 30);
assert.equal(native.length, 30);
assert.equal(selections.length, 60);
// RN Screens rejects a programmatic update to the already-selected tab
// (RNSTabsNavigationStateRejectionReasonRepeated). Count these no-ops
// separately. Still require every actual switch in order, in its own interval.
const repeated = events.filter(([kind, , reason]) => kind === "rejected" && reason === 1);
assert(
  !events.some(([kind, , reason]) => kind === "prevented" || (kind === "rejected" && reason !== 1)),
);
console.log("Requests for the already-selected tab", repeated.length);

function summary(times) {
  times.sort((a, b) => a - b);
  return {
    n: times.length,
    median: +times[Math.floor(times.length / 2)].toFixed(2),
    max: +times.at(-1).toFixed(2),
    under60Hz: times.filter((ms) => ms < 1000 / 60).length,
    under120Hz: times.filter((ms) => ms < 1000 / 120).length,
  };
}

const starts = visits.map((v) => v.start).concat(native.map((e) => e[1]));
// A missing hook must not look like successful reuse.
for (const name of ["decks", "scheduledCounts", "readCardPage"]) {
  assert(
    calls.some((call) => call.name === name && call.start < starts[3] && call.chars > 0),
    `Missing initial ${name} result`,
  );
}
for (const [index, visit] of visits.entries()) {
  assert.equal(visit.path, ["/statistics", "/browse", "/library"][index % 3]);
  assert.equal(native[index][2], index % 3);
}
const rows = selections.map(([, accepted, key, origin, tab], index) => {
  const start = starts[index];
  const end = starts[index + 1] ?? Infinity;
  assert.equal(origin, index < 30 ? 1 : 2);
  assert.equal(key, index % 3);
  assert.equal(tab, 1 + ((index + 1) % 3));
  assert(start <= accepted && accepted < end, "Unmatched clocks or switches");
  const frame = frames.find(
    ([, ts, , , selected, attached]) => ts >= accepted && ts < end && selected === tab && attached,
  );
  assert(frame, "No attached destination before the next switch");
  const row = { tab, origin, accepted: accepted - start, observed: frame[1] - start };
  if (!writes.length) return row;
  const matches = writes.filter(
    ([, begin, finish, selected]) =>
      selected === tab && start <= begin && begin <= finish && finish <= accepted,
  );
  assert.equal(matches.length, 1, "Expected a single native write for this selection");
  const [, begin, finish] = matches[0];
  return { ...row, beforeWrite: begin - start, nativeWrite: finish - begin };
});
for (const origin of [1, 2]) {
  for (const [offset, screen] of ["Decks", "Statistics", "Browse"].entries()) {
    const tab = offset + 1;
    const warm = rows.filter((r) => r.tab === tab && r.origin === origin).slice(1);
    console.log(
      JSON.stringify({
        path: origin === 1 ? "Expo" : "native",
        screen,
        attachedViews: events.find(([kind, index]) => kind === "views" && index === tab)?.[2],
        ...(writes.length && {
          beforeWrite: summary(warm.map((r) => r.beforeWrite)),
          nativeWrite: summary(warm.map((r) => r.nativeWrite)),
        }),
        accepted: summary(warm.map((r) => r.accepted)),
        observed: summary(warm.map((r) => r.observed)),
      }),
    );
  }
}
console.log(
  "Instrumented reads during warm Expo visits",
  calls.filter((call) => call.start >= starts[3] && call.start < starts[30]).length,
);
