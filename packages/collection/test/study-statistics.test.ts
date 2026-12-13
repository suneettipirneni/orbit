import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Commands, StatisticsDays, StudyStatistics } from "@orbit/contracts";
import { python } from "./legacy-engine.ts";
import { readStudyStatistics, type StudyTiming } from "../src/statistics/report.ts";
import { readStudyCardSearch } from "../src/statistics/card-search.ts";

test("study reports and live-card searches match Anki across scheduling boundaries", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-study-stats-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2"),
    reference = join(dir, "expected.json");
  execFileSync(python, [join(import.meta.dirname, "fixtures/statistics.py"), path, reference]);
  const expected: {
    timing: StudyTiming;
    reports: [number | null, StatisticsDays, StudyStatistics][];
    searches: [Commands["statisticsCards"]["input"], number[], string][];
  } = JSON.parse(await readFile(reference, "utf8"));
  for (const [deck, days, report] of expected.reports) {
    assert.deepEqual(readStudyStatistics(path, days, expected.timing, deck ?? undefined), report);
    assert.deepEqual(readStudyStatistics(path, days, expected.timing, deck ?? undefined, false), {
      ...report,
      forecast: [],
    });
  }
  for (const [input, ids, query] of expected.searches) {
    const result = readStudyCardSearch(path, input, expected.timing.cutoff);
    assert.deepEqual(result.ids, ids);
    if (!query.startsWith("cid:")) assert.equal(result.query, query);
  }
  assert.throws(() => readStudyStatistics(path, 7, expected.timing, 999), /deck no longer exists/);
});
