import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { openCollection } from "@orbit/anki-core";
import { hourlyPeriods } from "@orbit/contracts";
import { hourlyReviews } from "../src/native/hourly-reviews.ts";
import { seedHourlyReviews } from "./fixtures/hourly-reviews.ts";

test("local-hour counts and accuracy match dated learning, review and relearning answers", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-hours-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const { cutoff, entries } = seedHourlyReviews(path);
  using core = openCollection(path);
  const minutesWest = new Date().getTimezoneOffset();
  for (const search of ["", 'deck:"Natural history"', "deck:Archive"]) {
    for (const days of hourlyPeriods) {
      const expected = Array.from({ length: 24 }, () => ({ total: 0, correct: 0 }));
      for (const entry of entries) {
        if (entry.kind > 2 || search === "deck:Archive" || (search && !entry.scoped)) continue;
        if (days && entry.id < cutoff - days * 86_400_000) continue;
        const hour = new Date(entry.id - minutesWest * 60_000).getUTCHours();
        expected[hour].total++;
        if (entry.rating > 1) expected[hour].correct++;
      }
      assert.deepEqual(
        await hourlyReviews(core, { search, days }),
        expected,
        search + " / " + days,
      );
    }
  }
});
