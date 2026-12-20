import type { DatabaseSync } from "node:sqlite";
import { deckFold } from "./deck-collation.ts";
import { exactJson, stringifyExact } from "./schema-protobuf.ts";

type JsonObject = Record<string, unknown>;
export interface DeckSelection {
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Items included in the current selection. */
  selection?: { mode: "cards" | "notes"; ids: number[] };
}

function sourceDecks(db: DatabaseSync, modern: boolean) {
  if (modern) {
    const select = db.prepare("SELECT id,name FROM src.decks NOT INDEXED");
    select.setReadBigInts(true);
    return select.all().map((row) => ({ id: row.id as bigint, name: String(row.name) }));
  }
  const data = exactJson(String(db.prepare("SELECT decks FROM src.col").get()!.decks)) as Record<
    string,
    JsonObject
  >;
  return Object.entries(data).map(([id, deck]) => ({
    id: BigInt(id),
    name: String(deck.name).replaceAll("::", "\u001f"),
  }));
}

function selectNotes(
  db: DatabaseSync,
  options: DeckSelection,
  decks: { id: bigint; name: string }[],
) {
  db.exec("CREATE TEMP TABLE export_notes(id INTEGER PRIMARY KEY)");
  if (options.selection) {
    if (options.deckId !== undefined) throw Error("Choose a single export scope.");
    const { mode, ids } = options.selection;
    if (
      !["cards", "notes"].includes(mode) ||
      !Array.isArray(ids) ||
      !ids.length ||
      !ids.every((id) => Number.isSafeInteger(id) && id > 0)
    )
      throw Error("Select cards or notes to export.");
    const requested = [...new Set(ids)];
    const table = mode === "cards" ? "src.cards" : "src.notes";
    const where = " FROM " + table + " WHERE id IN (SELECT value FROM json_each(?))";
    const arg = JSON.stringify(requested);
    if (db.prepare("SELECT count(*) AS n" + where).get(arg)?.n !== requested.length)
      throw Error("Some selected " + mode + " no longer exist. Select them again.");
    db.prepare(
      "INSERT INTO export_notes SELECT " + (mode === "cards" ? "DISTINCT nid" : "id") + where,
    ).run(arg);
  } else if (options.deckId !== undefined) {
    const wanted = decks.find((deck) => String(deck.id) === String(options.deckId));
    if (!wanted) throw Error("The selected deck no longer exists.");
    const prefix = deckFold(wanted.name) + "\u001f";
    const family = decks
      .filter((d) => d.id === wanted.id || deckFold(d.name).startsWith(prefix))
      .map((d) => String(d.id));
    db.prepare(
      "INSERT INTO export_notes SELECT DISTINCT nid FROM src.cards WHERE did IN (SELECT value FROM json_each(?))",
    ).run(JSON.stringify(family));
  } else db.exec("INSERT INTO export_notes SELECT id FROM src.notes");
}

export function gatherDeckData(
  db: DatabaseSync,
  options: DeckSelection & { withScheduling: boolean },
  modern: boolean,
) {
  const decks = sourceDecks(db, modern);
  selectNotes(db, options, decks);
  db.exec(`INSERT INTO notes SELECT id,guid,mid,mod,usn,tags,flds,cast(sfld AS text),csum,0,'' FROM src.notes WHERE id IN export_notes;
           INSERT INTO cards SELECT id,nid,did,ord,cast(mod AS integer),usn,type,queue,
             CASE WHEN typeof(due)='integer' AND due BETWEEN -2147483648 AND 2147483647 THEN due ELSE 0 END,
             cast(ivl AS integer),factor,reps,lapses,left,
             CASE WHEN typeof(odue)='integer' AND odue BETWEEN -2147483648 AND 2147483647 THEN odue ELSE 0 END,
             odid,flags,data
             FROM src.cards WHERE nid IN export_notes;
           CREATE TEMP TABLE export_decks(id INTEGER PRIMARY KEY);
           CREATE TEMP TABLE export_types(id INTEGER PRIMARY KEY);
           INSERT INTO export_types SELECT DISTINCT mid FROM notes;`);
  if (options.withScheduling)
    db.exec(
      "INSERT INTO revlog SELECT id,cid,usn,ease,ivl,lastIvl,factor,time,type FROM src.revlog WHERE cid IN (SELECT id FROM cards)",
    );
  const ids = db.prepare(
    "SELECT DISTINCT did AS id FROM cards" +
      (options.withScheduling ? " UNION SELECT DISTINCT odid FROM cards WHERE odid!=0" : ""),
  );
  ids.setReadBigInts(true);
  const byId = new Map(decks.map((d) => [d.id, d]));
  const byName = new Map(decks.map((d) => [deckFold(d.name), d]));
  const selected = new Set<bigint>();
  for (const row of ids.iterate()) {
    let deck = byId.get(row.id as bigint);
    while (deck && !selected.has(deck.id)) {
      selected.add(deck.id);
      const cut = deck.name.lastIndexOf("\u001f");
      deck = cut < 0 ? undefined : byName.get(deckFold(deck.name.slice(0, cut)));
    }
  }
  if (!options.withScheduling) selected.delete(1n);
  const selectDeck = db.prepare("INSERT INTO export_decks VALUES (?)");
  for (const id of selected) selectDeck.run(id);

  if (modern) {
    db.exec(`INSERT OR REPLACE INTO decks SELECT * FROM src.decks NOT INDEXED WHERE id IN export_decks;
      INSERT INTO notetypes SELECT * FROM src.notetypes NOT INDEXED WHERE id IN export_types;
      INSERT INTO fields SELECT * FROM src.fields NOT INDEXED WHERE ntid IN export_types;
      INSERT INTO templates SELECT * FROM src.templates NOT INDEXED WHERE ntid IN export_types;
      DELETE FROM config WHERE key='creationOffset';
      INSERT INTO config SELECT * FROM src.config WHERE key='creationOffset';`);
  } else {
    const raw = db.prepare("SELECT models,decks,conf FROM src.col").get()!;
    const sourceModels = exactJson(String(raw.models)) as JsonObject;
    const sourceDecks = exactJson(String(raw.decks)) as JsonObject;
    const globals = exactJson(String(raw.conf)) as JsonObject;
    const empty = db.prepare("SELECT decks,conf FROM main.col").get()!;
    const destDecks = exactJson(String(empty.decks)) as JsonObject;
    const destConfig = exactJson(String(empty.conf)) as JsonObject;
    destConfig.creationOffset = globals.creationOffset;
    for (const id of selected) destDecks[String(id)] = sourceDecks[String(id)];
    const models: JsonObject = Object.create(null);
    const mids = db.prepare("SELECT id FROM export_types");
    mids.setReadBigInts(true);
    for (const { id } of mids.iterate()) models[String(id)] = sourceModels[String(id)];
    db.prepare("UPDATE col SET models=?, decks=?, conf=?").run(
      stringifyExact(models),
      stringifyExact(destDecks),
      stringifyExact(destConfig),
    );
  }
  db.prepare("UPDATE col SET crt=(SELECT crt FROM src.col), mod=?, scm=?").run(
    Date.now(),
    Date.now(),
  );
  const tomorrow = Date.now() + 86_400_000;
  for (const table of ["notes", "cards", "revlog"]) {
    if (db.prepare("SELECT 1 FROM " + table + " WHERE id>? LIMIT 1").get(tomorrow))
      throw Error("The collection contains an invalid timestamp ID.");
  }
}
