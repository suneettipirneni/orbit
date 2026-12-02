import type { CoreCollection } from "@orbit/anki-core";
import { studyTiming } from "./library.ts";
import type { Commands } from "@orbit/contracts";

/** Match the pinned native future_due graph, including original filtered-deck due dates. */
export function forecastCardSearch(
  core: CoreCollection,
  input: Commands["forecastCardSearch"]["input"],
) {
  if (
    !Number.isSafeInteger(input.lower) ||
    !Number.isSafeInteger(input.upper) ||
    input.upper < input.lower
  )
    throw Error("Choose a valid forecast range.");
  const scope = core.invoke<{ ids: string[] }>("SearchCards", { search: input.search }).ids;
  const timing = studyTiming(core);
  const matches = core.query(
    `WITH scoped AS (
    SELECT id, queue, CASE WHEN odid != 0 THEN odue ELSE due END AS due
    FROM cards WHERE id IN (SELECT value FROM json_each(?)) AND type != 0 AND queue != -1
  ), offsets AS (
    SELECT id, queue, CASE WHEN due > 1000000000 THEN CAST((due - ?) / 86400 AS INTEGER)
      ELSE due - ? END AS day FROM scoped
  ) SELECT id FROM offsets WHERE day BETWEEN ? AND ?
    AND (day > 0 OR queue NOT IN (-2, -3)) ORDER BY id`,
    [JSON.stringify(scope), timing.cutoff, timing.today, input.lower, input.upper],
  );
  return "cid:" + (matches.map(([id]) => id).join(",") || "0");
}
