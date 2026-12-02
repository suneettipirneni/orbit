import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { studyTiming } from "./library.ts";

type Selection = Commands["distributionCardSearch"]["input"];

// Anki's graphs infer the age of older cards from their original due date.
// Feed that age to the collection's native FSRS function, including for new
// cards that already have a memory state (which prop:r omits).
const retrievability = `
  WITH scoped AS (
    SELECT *, iif(odid != 0, odue, due) AS original_due
    FROM cards WHERE id IN (SELECT value FROM json_each(?))
      AND extract_fsrs_variable(data, 's') IS NOT NULL
      AND extract_fsrs_variable(data, 'd') IS NOT NULL
  ), ages AS (
    SELECT *, CASE
      WHEN typeof(json_extract(data, '$.lrt')) = 'integer'
        THEN :now - json_extract(data, '$.lrt')
      WHEN (type != 0 AND original_due <= 365000) OR queue IN (2,3) OR (type = 2 AND queue < 0)
        THEN max(0, CASE WHEN queue = 1 THEN :now - original_due + ivl * 86400
                         ELSE (:today - original_due + ivl) * 86400 END)
      ELSE :now - original_due END AS elapsed
    FROM scoped
  )
  SELECT id, extract_fsrs_retrievability(json_set(data, '$.lrt', 0), 0, 0, 0, 0, elapsed & 4294967295)
  FROM ages`;
const classicEase = `
  SELECT id, factor / 10 FROM cards WHERE id IN (SELECT value FROM json_each(?))
    AND type IN (2,3) AND (extract_fsrs_variable(data, 's') IS NULL OR extract_fsrs_variable(data, 'd') IS NULL)`;
const difficulty = `
  SELECT id, extract_fsrs_variable(data, 'd') FROM cards WHERE id IN (SELECT value FROM json_each(?))
    AND extract_fsrs_variable(data, 's') IS NOT NULL AND extract_fsrs_variable(data, 'd') IS NOT NULL`;

function binValue(metric: Selection["metric"], value: number) {
  if (metric === "ease") return value;
  const fraction = metric === "difficulty" ? Math.fround(Math.fround(value - 1) / 9) : value;
  const percent = Math.fround(fraction * 100);
  return percent === 100 ? 99 : Math.max(0, Math.floor(percent));
}

export function distributionCardSearch(core: CoreCollection, input: Selection) {
  const { metric, search, lower, upper } = input;
  const ids = (query: string) =>
    core.invoke<{ ids: string[] }>("SearchCards", { search: query }).ids;
  const scope = JSON.stringify(ids(search).map(Number));
  const rows =
    metric === "retrievability"
      ? core.query(retrievability, [scope, Math.floor(Date.now() / 1000), studyTiming(core).today])
      : core.query(metric === "ease" ? classicEase : difficulty, [scope]);
  const matching = new Set(
    rows.flatMap(([id, value]) => {
      const bin = binValue(metric, Number(value));
      return bin >= lower && (upper === undefined || bin < upper) ? [String(id)] : [];
    }),
  );
  const property = { ease: "ease", retrievability: "r", difficulty: "d" }[metric];
  const terms = [
    search && "(" + search + ")",
    metric === "ease" && "is:review",
    "prop:" + property + ">=" + lower / 100,
    upper !== undefined && "prop:" + property + "<" + upper / 100,
  ];
  const query = terms.filter(Boolean).join(" ");
  const native = ids(query);
  return native.length === matching.size && native.every((id) => matching.has(id))
    ? query
    : "cid:" + (Array.from(matching).join(",") || "0");
}
