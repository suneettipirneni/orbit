import { DatabaseSync } from "node:sqlite";

export function collectionCounts(path: string) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    const tables = new Set(
      db
        .prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table'")
        .all()
        .map((row) => row.name),
    );
    if (!["col", "notes", "cards", "revlog"].every((table) => tables.has(table)))
      throw Error("The package does not contain an Anki collection.");
    const version = db.prepare("SELECT ver FROM col").get()?.ver;
    if (typeof version !== "number" || version < 11 || version > 18)
      throw Error("Unsupported Anki collection schema.");
    if (version >= 15 && !tables.has("decks"))
      throw Error("The package is missing its decks table.");
    const deckCount = tables.has("decks")
      ? "SELECT count(*) FROM decks NOT INDEXED"
      : "SELECT count(*) FROM json_each((SELECT decks FROM col))";
    const row = db
      .prepare(`SELECT (${deckCount}) AS decks,
      (SELECT count(*) FROM notes NOT INDEXED) AS notes, (SELECT count(*) FROM cards NOT INDEXED) AS cards,
      (SELECT count(*) FROM revlog NOT INDEXED WHERE ease>0) AS reviews`)
      .get()!;
    return {
      decks: Number(row.decks),
      notes: Number(row.notes),
      cards: Number(row.cards),
      reviews: Number(row.reviews),
    };
  } finally {
    db.close();
  }
}
