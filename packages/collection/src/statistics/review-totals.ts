import type { DatabaseSync } from "node:sqlite";
import type { StudyDay, StudyStatistics } from "@orbit/contracts";
import { DAY_MS, type deckScope } from "./scope.ts";

type Scope = ReturnType<typeof deckScope>;

// Use the timestamp primary key for broad reports, avoiding a temporary
// sort of the entire review log. For a small deck, let SQLite probe the
// card index once per member instead of reading unrelated reviews.
// The one-fifth cutoff is a heuristic from the large collection fixture.
// Stop counting as soon as the scope crosses it.
function prefersDayRanges(db: DatabaseSync, scope: Scope) {
  if (!scope.params.length) return true;
  return !!db
    .prepare(`SELECT 1 FROM cards WHERE ${scope.cards}
    LIMIT 1 OFFSET (SELECT count(*) / 5 FROM cards)`)
    .get(...scope.params);
}

const ratings = [1, 2, 3, 4];
const byRating = ratings.map((grade) => {
  const filter = `FILTER (WHERE ease = ${grade} AND type BETWEEN 0 AND 3)`;
  return `count(*) ${filter} AS answers${grade}, sum(time) ${filter} AS millis${grade}`;
});

// Retention includes some entries that don't contribute to the answer chart.
const mature = "lastIvl >= 21 AND (type != 3 OR factor != 0)";
const young =
  "lastIvl < 21 AND (type = 1 OR lastIvl <= -86400 OR lastIvl >= 1) AND (type != 3 OR factor != 0)";
const totals = `${byRating.join(", ")},
  count(*) FILTER (WHERE type=0 AND ease<=4) AS learn,
  count(*) FILTER (WHERE type=2 AND ease<=4) AS relearn,
  count(*) FILTER (WHERE ease<>1 AND ${mature}) AS maturePassed,
  count(*) FILTER (WHERE ease=1 AND ${mature}) AS matureFailed,
  count(*) FILTER (WHERE ease<>1 AND ${young}) AS youngPassed,
  count(*) FILTER (WHERE ease=1 AND ${young}) AS youngFailed`;

function* dailyRows(db: DatabaseSync, history: StudyDay[], scope: Scope) {
  if (prefersDayRanges(db, scope)) {
    // Two independent primary-key seeks keep short histories cheap even
    // when the chart spans a year.
    const bounds = db
      .prepare(
        "SELECT (SELECT min(id) FROM revlog) AS oldest, (SELECT max(id) FROM revlog) AS newest",
      )
      .get()!;
    if (bounds.oldest === null) return;
    const member = scope.params.length
      ? `AND EXISTS (SELECT 1 FROM cards WHERE cards.id = revlog.cid AND ${scope.cards})`
      : "";
    const daily = db.prepare(
      `SELECT ${totals} FROM revlog WHERE id>=? AND id<? AND ease>0 ${member}`,
    );
    for (const day of history) {
      if (day.startMs + DAY_MS <= Number(bounds.oldest) || day.startMs > Number(bounds.newest))
        continue;
      yield { day, row: daily.get(day.startMs, day.startMs + DAY_MS, ...scope.params)! };
    }
  } else {
    const start = history[0].startMs;
    const rows =
      db.prepare(`SELECT CAST((id - ?) / ${DAY_MS} AS INTEGER) AS day, ${totals} FROM revlog WHERE id>=? AND id<? AND ease>0 AND ${scope.reviews}
      GROUP BY day`);
    for (const row of rows.iterate(start, start, start + history.length * DAY_MS, ...scope.params))
      yield { day: history[Number(row.day)], row };
  }
}

export function reviewTotals(db: DatabaseSync, history: StudyDay[], scope: Scope) {
  const retention: StudyStatistics["retention"] = { young: [0, 0], mature: [0, 0] };
  let learn = 0,
    relearn = 0;
  for (const { day, row } of dailyRows(db, history, scope)) {
    learn += Number(row.learn);
    relearn += Number(row.relearn);
    retention.mature[0] += Number(row.maturePassed);
    retention.mature[1] += Number(row.matureFailed);
    retention.young[0] += Number(row.youngPassed);
    retention.young[1] += Number(row.youngFailed);
    for (const grade of ratings) {
      day.answers[grade - 1] = Number(row["answers" + grade]);
      day.milliseconds[grade - 1] = Number(row["millis" + grade]);
    }
  }
  return { learn, relearn, retention };
}
