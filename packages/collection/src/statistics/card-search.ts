import type { Commands } from "@orbit/contracts";
import { withReadOnlyCollection } from "../read-only-collection.ts";
import { DAY_MS, deckScope, graded } from "./scope.ts";

type SearchWindow = Commands["statisticsCards"]["input"];

function relativeQuery(input: SearchWindow, cutoff: number, deckQuery: string) {
  const age = (cutoff * 1000 - input.endMs) / DAY_MS;
  const days = (input.endMs - input.startMs) / DAY_MS;
  if (age < 0 || !Number.isInteger(age) || !Number.isInteger(days) || (days !== 1 && age !== 0))
    return;
  const term =
    (days === 1 ? "prop:rated=" + -age : "rated:" + days) +
    (input.rating === undefined ? "" : ":" + input.rating);
  if (!deckQuery) return term;
  return (deckQuery.includes(" OR ") ? "(" + deckQuery + ")" : deckQuery) + " " + term;
}

export function readStudyCardSearch(path: string, input: SearchWindow, cutoff: number) {
  return withReadOnlyCollection(path, (db) => {
    const scope = deckScope(db, input.deckId);
    const rating = input.rating === undefined ? [] : [input.rating];
    // A deck scope already restricts results to existing cards. For the
    // whole collection, check each distinct ID once after grouping reviews.
    const live =
      input.deckId === undefined
        ? "HAVING EXISTS (SELECT 1 FROM cards WHERE cards.id = revlog.cid)"
        : "";
    const ids = db
      .prepare(`SELECT cid FROM revlog WHERE id >= ? AND id < ? AND ${graded}
      AND ${scope.reviews} ${rating.length ? "AND ease = ?" : ""}
      GROUP BY cid ${live} ORDER BY cid`)
      .all(input.startMs, input.endMs, ...scope.params, ...rating)
      .map((row) => Number(row.cid));
    return { ids, query: relativeQuery(input, cutoff, scope.query) };
  });
}
