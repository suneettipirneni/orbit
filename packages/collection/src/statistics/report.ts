import type { DatabaseSync } from "node:sqlite";
import type { StatisticsDays, StudyDay, StudyStatistics } from "@orbit/contracts";
import { withReadOnlyCollection } from "../read-only-collection.ts";
import { DAY_MS, deckScope, graded } from "./scope.ts";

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
    let learn = 0,
      relearn = 0;
    const rows = db
      .prepare(`SELECT CAST((id - ?) / ${DAY_MS} AS INTEGER) AS day, ease, type,
      count(*) AS count, sum(time) AS millis FROM revlog
      WHERE id >= ? AND id < ? AND ${graded} AND ${scope.reviews} GROUP BY day, ease, type`)
      .all(start, start, end, ...scope.params);
    for (const row of rows) {
      const day = history[Number(row.day)],
        rating = Number(row.ease) - 1,
        count = Number(row.count);
      day.answers[rating] += count;
      day.milliseconds[rating] += Number(row.millis);
      if (row.type === 0) learn += count;
      if (row.type === 2) relearn += count;
    }
    const retention: StudyStatistics["retention"] = { young: [0, 0], mature: [0, 0] };
    const retained = db
      .prepare(`SELECT lastIvl >= 21 AS mature, ease = 1 AS failed, count(*) AS count
      FROM revlog WHERE id >= ? AND id < ? AND ease > 0 AND (type != 3 OR factor != 0)
      AND (type = 1 OR lastIvl <= -86400 OR lastIvl >= 1) AND ${scope.reviews} GROUP BY mature, failed`)
      .all(start, end, ...scope.params);
    for (const row of retained)
      retention[row.mature ? "mature" : "young"][Number(row.failed)] = Number(row.count);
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
