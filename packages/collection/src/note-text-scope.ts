import type { DatabaseSync } from "node:sqlite";
import { isSubdeck, type ExportRequest } from "@orbit/contracts";

interface MetadataRow {
  /** Identifier for this metadata row. */
  id: string;
  /** Name identifying this metadata row. */
  name: string;
}
export function exportMetadata(db: DatabaseSync) {
  const modern = db
    .prepare("select 1 from sqlite_schema where type='table' and name='notetypes'")
    .get();
  const decks = db
    .prepare(
      modern
        ? "select cast(id as text) as id, replace(name, char(31), '::') as name from decks not indexed"
        : "select key as id, json_extract(value, '$.name') as name from col, json_each(col.decks)",
    )
    .all() as unknown as MetadataRow[];
  const types = db
    .prepare(
      modern
        ? "select cast(id as text) as id, name from notetypes not indexed"
        : "select key as id, json_extract(value, '$.name') as name from col, json_each(col.models)",
    )
    .all() as unknown as MetadataRow[];
  return {
    decks: new Map(decks.map((deck) => [deck.id, deck.name])),
    types: new Map(types.map((type) => [type.id, type.name])),
  };
}

export function selectTextExportRows(
  db: DatabaseSync,
  args: ExportRequest,
  decks: Map<string, string>,
) {
  const exportCards = args.format === "cards";
  db.exec("create temp table export_rows (id integer primary key)");
  const { selection, deckId } = args;
  if (selection) {
    if (deckId !== undefined) throw Error("Choose a selection-compatible format and scope.");
    if (
      !["cards", "notes"].includes(selection.mode) ||
      !Array.isArray(selection.ids) ||
      !selection.ids.length ||
      !selection.ids.every((id) => Number.isSafeInteger(id) && id > 0)
    ) {
      throw Error("Select cards or notes to export.");
    }
    const ids = [...new Set(selection.ids)];
    const cards = selection.mode === "cards";
    const from = cards ? "from cards" : "from notes";
    const where = "where id in (select value from json_each(?))";
    const value = JSON.stringify(ids);
    if (db.prepare(`select count(*) as n ${from} ${where}`).get(value)?.n !== ids.length) {
      throw Error(`Some selected ${selection.mode} no longer exist. Select them again.`);
    }
    if (exportCards && !cards) {
      db.prepare(
        "insert into export_rows select id from cards where nid in (select value from json_each(?))",
      ).run(value);
    } else {
      const column = cards && !exportCards ? "distinct nid" : "id";
      db.prepare(`insert into export_rows select ${column} ${from} ${where}`).run(value);
    }
  } else if (deckId !== undefined) {
    const name = decks.get(String(deckId));
    if (name === undefined) throw Error("The selected deck no longer exists.");
    const family = [...decks].filter(
      ([id, child]) => id === String(deckId) || isSubdeck(child, name),
    );
    db.prepare(`insert into export_rows select ${exportCards ? "id" : "distinct nid"} from cards
                where did in (select value from json_each(?))`).run(
      JSON.stringify(family.map(([id]) => id)),
    );
  } else {
    db.exec(`insert into export_rows select id from ${exportCards ? "cards" : "notes"}`);
  }
}
