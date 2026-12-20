// Run with node --test apps/web/benchmark-frontend.ts. Measure data work in
// isolation. Use benchmark-navigation.ts for browser and paint timings.
import test from "node:test";
import assert from "node:assert/strict";
import { indexActivity } from "./src/components/time-machine/activity-index.ts";
import { filterMedia, mediaCounts } from "./src/components/media-library/filter-media.ts";

function measure(label: string, run: () => unknown) {
  run();
  const times = Array.from({ length: 21 }, () => {
    const start = performance.now();
    run();
    return performance.now() - start;
  }).sort((a, b) => a - b);
  console.log(label, { medianMs: +times[10].toFixed(3) });
}

test("Time Machine range edits on a dense month", () => {
  const rows = Array.from({ length: 100000 }, (_, i) => ({ time: i * 25000, count: 1 + (i % 5) }));
  const end = rows.at(-1)!.time;
  const ranges = Array.from({ length: 100 }, (_, i) => ({ from: i * 25000, to: end - i * 25000 }));
  const index = indexActivity(rows);
  const edits = () => ranges.map((range) => index.selection(range).events);
  assert.deepEqual(
    edits(),
    ranges.map(({ from, to }) =>
      rows.reduce((n, r) => n + (r.time >= from && r.time <= to ? r.count : 0), 0),
    ),
  );
  measure("index and 96 bars", () => indexActivity(rows).histogram(0, end, 96));
  measure("100 range edits", edits);
  measure("recorded days", () => index.recordedDays());
});

test("collection media searches", () => {
  const files = Array.from({ length: 100000 }, (_, i) => ({
    name: "Álbum " + i + " - Track " + i + ".mp3",
    kind: "Audio" as const,
    size: i,
    modified: i,
    version: "a",
  }));
  const query = "Track 975";
  const search = () => filterMedia(files, "All", query, "name");
  assert.deepEqual(
    search(),
    files.filter((file) => file.name.toLowerCase().includes(query.toLowerCase())),
  );
  measure("media type counts", () => mediaCounts(files));
  measure("warm media search", search);
});
