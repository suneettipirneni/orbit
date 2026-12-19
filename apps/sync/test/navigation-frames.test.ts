import assert from "node:assert/strict";
import test from "node:test";
import { frameSamples } from "./navigation/frames.ts";

const event = (name: string, ts: number) => ({ name, ts, pid: 1, tid: 2 });
const visit = [
  {
    ...event("AnimationFrame", 100),
    ph: "b",
    args: { id: "A", animation_frame_timing_info: { begin_frame_id: { sequence_number: 17 } } },
  },
  { ...event("ProxyMain::BeginMainFrame", 500), dur: 7500, args: { begin_frame_id: 17 } },
  event("orbit-nav:library:0:click", 1000),
  event("Paint", 1300),
  event("orbit-nav:library:0:dom", 3000),
  event("orbit-nav:library:0:end", 9000),
];
function presentation(id: string, sequence: number, ts: number) {
  return {
    ...event("AnimationFrame::Presentation", ts),
    args: { id, begin_frame_id: { sequence_number: sequence } },
  };
}

test("follow the populated frame even when the next click beats presentation", () => {
  const rows = frameSamples(
    [
      ...visit,
      event("Paint", 5000),
      event("orbit-nav:browser:1:click", 9100),
      presentation("B", 17, 9500),
      presentation("A", 18, 17000),
    ].reverse(),
    "library",
  );
  assert.deepEqual(rows, { clicks: 1, dom: [2], main: [7], presentation: [16] });
});

test("exclude other threads, stale paints, dropped frames and missing samples", () => {
  assert.deepEqual(
    frameSamples(
      [
        ...visit,
        { ...event("Paint", 4000), tid: 3 },
        event("Paint", 9500),
        event("orbit-nav:library:2:click", 12000),
      ],
      "library",
    ),
    { clicks: 2, dom: [2], main: [], presentation: [] },
  );
  assert.deepEqual(
    frameSamples(
      [
        ...visit,
        event("Paint", 5000),
        presentation("A", 0, 9000),
        { ...presentation("A", 17, 9800), pid: 3 },
      ],
      "library",
    ).presentation,
    [],
  );
});
