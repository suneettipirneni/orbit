import assert from "node:assert/strict";
import type { CoreCollection } from "../../../../packages/anki-core/src/index.ts";

// A separate specification for test collections. Reading the production
// trigger list would make the test blind to a table the triggers forgot.
// SELECT * also catches a changed column missing from the wire projection.
const shared = {
  cards: "id",
  notes: "id",
  revlog: "id",
  decks: "id",
  deck_config: "id",
  notetypes: "id",
  fields: "ntid,ord",
  templates: "ntid,ord",
  tags: "tag",
  graves: "oid,type",
  orbit_sets: "id",
  orbit_set_cards: "set_id,guid,ord",
  orbit_resolutions: "id",
};

// The config table mixes shared values, device preferences and implicit
// defaults. Absence and materializing a default have the same meaning.
const defaults = {
  rollover: 4,
  collapseTime: 1200,
  newSpread: 0,
  dayLearnFirst: false,
  loadBalancerEnabled: true,
  fsrsShortTermWithStepsEnabled: false,
  fsrs: false,
  newCardsIgnoreReviewLimit: false,
  applyAllParentLimits: false,
};

export function snapshot(db: CoreCollection) {
  const rows = new Map<string, string>();
  for (const [table, key] of Object.entries(shared)) {
    for (const [id, ...row] of db.query(`SELECT json_array(${key}), * FROM ${table}`))
      rows.set(table + ":" + id, JSON.stringify(row));
  }
  const config = new Map(
    db
      .query("SELECT key,CAST(val AS TEXT) FROM config")
      .map(([key, value]) => [String(key), String(value)] as const),
  );
  for (const [key, fallback] of Object.entries(defaults))
    rows.set("config:" + JSON.stringify([key]), config.get(key) ?? JSON.stringify(fallback));
  for (const key of ["savedFilters", "flagLabels", "orbitDeckCovers"]) {
    const items = JSON.parse(config.get(key) ?? "{}");
    for (const [name, value] of Object.entries(items))
      rows.set("library:" + JSON.stringify([key, name]), JSON.stringify(value));
  }
  return rows;
}

type Rows = ReturnType<typeof snapshot>;

export function changedKeys(before: Rows, after: Rows) {
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((key) => before.get(key) !== after.get(key))
    .sort();
}

export function assertSameRows(expected: Rows, actual: Rows) {
  // Cap the output for large imports. A missing card ID is more useful
  // than dumping every byte of the note type and deck template blobs.
  const diff = changedKeys(expected, actual);
  assert.deepEqual(diff.slice(0, 10), [], "mismatched rows: " + diff.slice(0, 10).join(", "));
}

// A new upstream table needs an explicit decision about what travels.
// col stores the local file's version and clocks. config is split by key
// above. Most orbit_* tables store replication bookkeeping, so list the
// few whose contents are user data explicitly in shared.
export function checkInventory(db: CoreCollection) {
  const upstream = db
    .query(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB 'orbit_*' ORDER BY name",
    )
    .map(([name]) => name);
  const tables = Object.keys(shared);
  assert.deepEqual(
    upstream,
    ["col", "config", ...tables.filter((name) => !name.startsWith("orbit_"))].sort(),
  );
  // A new UNIQUE constraint gives REPLACE another way to remove a
  // row without firing its delete trigger. Check the actual indexed
  // columns so an upstream change prompts a review of remember_name_owner.
  const unique = [...tables, "config"].flatMap((table) =>
    db
      .query(
        `SELECT i.name, c.name FROM pragma_index_list(?) AS i
       JOIN pragma_index_info(i.name) AS c
       WHERE i."unique" = 1 AND i.origin != 'pk'
       ORDER BY i.name, c.seqno`,
        [table],
      )
      .map(([index, column]) => [table, index, column]),
  );
  assert.deepEqual(unique, [
    ["decks", "idx_decks_name", "name"],
    ["notetypes", "idx_notetypes_name", "name"],
    ["fields", "idx_fields_name_ntid", "name"],
    ["fields", "idx_fields_name_ntid", "ntid"],
    ["templates", "idx_templates_name_ntid", "name"],
    ["templates", "idx_templates_name_ntid", "ntid"],
  ]);
  // A dropped or renamed trigger silently leaves the corresponding
  // operation invisible. Check all three events after every reopen.
  const events = [...tables, "config"].flatMap((table) =>
    ["insert", "update", "delete"].map((event) => "orbit_" + table + "_" + event),
  );
  // A key allocated during INSERT is visible only to the AFTER hook.
  for (const [table, key] of Object.entries(shared))
    if (key === "id") events.push("orbit_" + table + "_assigned");
  const installed = db
    .query(
      "SELECT name FROM sqlite_temp_schema WHERE type='trigger' AND name GLOB 'orbit_*' ORDER BY name",
    )
    .map(([name]) => name);
  assert.deepEqual(installed, events.sort());
}
