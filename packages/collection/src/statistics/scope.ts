import type { DatabaseSync } from "node:sqlite";
import { foldAnkiName } from "@orbit/anki.js/node";
import { orderedNames } from "../ordered-names.ts";

export const DAY_MS = 86_400_000;
export const graded = "ease BETWEEN 1 AND 4 AND type BETWEEN 0 AND 3";

export function deckScope(db: DatabaseSync, deckId?: number) {
  if (deckId === undefined) return { cards: "1", reviews: "1", query: "", params: [] };
  const decks = db
    .prepare("SELECT id, name FROM decks NOT INDEXED")
    .all()
    .map((row) => ({
      id: Number(row.id),
      name: String(row.name),
    }));
  const parent = decks.find((deck) => deck.id === deckId);
  if (!parent) throw Error("This deck no longer exists.");
  const prefix = foldAnkiName(parent.name) + "\x1f";
  const ids = orderedNames(
    decks.filter((deck) => deck.id === deckId || foldAnkiName(deck.name).startsWith(prefix)),
  ).map((deck) => deck.id);
  // Anki indexes original decks only for cards borrowed by a filtered
  // deck. Spell out the partial index predicate so both branches can seek.
  const cards =
    "(did IN (SELECT value FROM json_each(?)) OR (odid != 0 AND odid IN (SELECT value FROM json_each(?))))";
  const encoded = JSON.stringify(ids);
  return {
    cards,
    reviews: "cid IN (SELECT id FROM cards WHERE " + cards + ")",
    query: ids.map((id) => "did:" + id).join(" OR "),
    params: [encoded, encoded],
  };
}
