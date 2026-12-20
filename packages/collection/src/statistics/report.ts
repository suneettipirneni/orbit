import type { DatabaseSync } from "node:sqlite";
import type { StatisticsDays, StudyDay, StudyStatistics } from "@orbit/contracts";
import { withReadOnlyCollection } from "../read-only-collection.ts";
import { reviewTotals } from "./review-totals.ts";
import { DAY_MS, deckScope } from "./scope.ts";

export interface StudyTiming {
  /** Current study day in the collection's scheduler. */
  today: number;
  /** End of the current scheduling day. */
  cutoff: number;
}

function emptyHistory(days: StatisticsDays, end: number): StudyDay[] {
  const local = new Date(end);
  // Calendar labels follow the profile's local day, even across a DST change.
  const civilEnd = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
  return Array.from({ length: days }, (_, index) => {
    const offset = (days - index) * DAY_MS;
    return {
      date: new Date(civilEnd - offset).toISOString().slice(0, 10),
      startMs: end - offset,
      answers: [0, 0, 0, 0],
      milliseconds: [0, 0, 0, 0],
    };
  });
}

function dueForecast(db: DatabaseSync, timing: StudyTiming, scope: ReturnType<typeof deckScope>) {
  const forecast = Array<number>(30).fill(0);
  const rows = db
    .prepare(`WITH scheduled AS (
    SELECT queue, CASE WHEN odid != 0 THEN odue ELSE due END AS scheduled_due
    FROM cards WHERE type != 0 AND queue != -1 AND ${scope.cards}
  ), offsets AS (
    SELECT queue, CASE WHEN scheduled_due > 1000000000 THEN CAST((scheduled_due - ?) / 86400 AS INTEGER)
      ELSE scheduled_due - ? END AS day FROM scheduled
  ) SELECT day, count(*) AS count FROM offsets
    WHERE day BETWEEN 0 AND 29 AND (day > 0 OR queue NOT IN (-2,-3)) GROUP BY day`)
    .all(...scope.params, timing.cutoff, timing.today);
  for (const row of rows) forecast[Number(row.day)] = Number(row.count);
  return forecast;
}

export function readStudyStatistics(
  path: string,
  days: StatisticsDays,
  timing: StudyTiming,
  deckId?: number,
  includeForecast = true,
): StudyStatistics {
  return withReadOnlyCollection(path, (db) => {
    const scope = deckScope(db, deckId);
    const end = timing.cutoff * 1000;
    const start = end - days * DAY_MS;
    const history = emptyHistory(days, end);
    const { learn, relearn, retention } = reviewTotals(db, history, scope);
    // Anki buckets card creation timestamps by whole seconds, rounding the day up.
    const added = db
      .prepare(`SELECT count(*) AS count FROM cards WHERE id >= ? AND id < ? AND ${scope.cards}`)
      .get(start + 1000, end + 1000, ...scope.params)!;
    return {
      history,
      learn,
      relearn,
      added: Number(added.count),
      retention,
      forecast: includeForecast ? dueForecast(db, timing, scope) : [],
      scopeQuery: scope.query,
    };
  });
}
