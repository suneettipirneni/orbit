// Build the two small lookup tables needed while walking review history.
// Keep field fingerprints instead of retaining the text of every card.
// Every SQL ID crosses into JS as text so a 64-bit ID can't be rounded
// into another record. GUID and template position form a card reference
// just as they do in the study-set store.

import { cardKey } from "@orbit/contracts";
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { deckFold } from "@orbit/anki.js/node/snapshot";
import { Identities } from "./identity.ts";

function hash(value: unknown) {
  return createHash("sha256").update(String(value)).digest("hex");
}

// Include field order, template definitions and model settings. Two
// identical field strings can mean different things after a template
// edit. Exclude metadata like the last sync number and modification time.
function models(db: DatabaseSync, names: Identities<string>) {
  const result = new Map<string, string>();
  const parts = db.prepare(
    `SELECT name,hex(config) AS config FROM fields NOT INDEXED WHERE ntid=? ORDER BY ord`,
  );
  const templates = db.prepare(
    `SELECT name,hex(config) AS config FROM templates NOT INDEXED WHERE ntid=? ORDER BY ord`,
  );
  for (const { id, name, config } of db
    .prepare("SELECT CAST(id AS TEXT) AS id,name,hex(config) AS config FROM notetypes NOT INDEXED")
    .iterate()) {
    const key = String(id);
    const signature = hash(JSON.stringify([name, config, parts.all(key), templates.all(key)]));
    result.set(key, signature);
    names.add(deckFold(String(name)), signature);
  }
  return result;
}

interface Note {
  /** Identifier for this note. */
  id: string;
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Note fields in schema order. */
  fields: string;
  /** Body content to render. */
  content: string;
  /** Note type used to interpret the fields. */
  model: string;
  /** Number of cards in the current scope. */
  cards: number;
  /** Number of reviews in the current scope. */
  reviews: number;
}
interface Card {
  /** Note associated with the current card or edit. */
  note: Note;
  /** Portable identity of the referenced record. */
  reference: string;
  /** Current state of the card. */
  state: string;
}

export function readCollection(db: DatabaseSync) {
  const noteTypes = new Identities<string>();
  const types = models(db, noteTypes);
  const presets = new Identities<string>();
  for (const { name, config } of db
    .prepare("SELECT name,hex(config) AS config FROM deck_config NOT INDEXED")
    .iterate())
    presets.add(deckFold(String(name)), hash(JSON.stringify([name, config])));
  const decks = new Identities<string>();
  const paths = new Map<string, string>();
  for (const { id, name, kind } of db
    .prepare("SELECT CAST(id AS TEXT) AS id,name,hex(kind) AS kind FROM decks NOT INDEXED")
    .iterate()) {
    paths.set(String(id), String(name));
    decks.add(deckFold(String(name)), hash(JSON.stringify([name, kind])));
  }
  const notes = new Identities<Note>();
  const byNote = new Map<string, Note>();
  const fieldValues = new Set<string>();
  const rows = db.prepare(
    "SELECT CAST(id AS TEXT) AS id,guid,CAST(mid AS TEXT) AS mid,flds,tags FROM notes ORDER BY notes.id",
  );
  for (const row of rows.iterate()) {
    const model = types.get(String(row.mid));
    if (!model) throw Error("Repair notes with missing note types before comparing.");
    const fields = hash(row.flds);
    const tags = String(row.tags).trim().split(/\s+/).sort();
    const note = {
      id: String(row.id),
      guid: String(row.guid).trim() ? String(row.guid) : "",
      fields,
      model,
      content: hash(JSON.stringify([model, fields, tags])),
      cards: 0,
      reviews: 0,
    };
    notes.add(note.guid, note);
    byNote.set(note.id, note);
    fieldValues.add(fields);
  }
  const cards = new Identities<Card>();
  const byCard = new Map<string, Card>();
  // Review due dates are offsets from the collection's day zero.
  // Matching numbers in unrelated collections may name different days.
  // An untouched new card's due value is a queue position instead.
  const origin = db.prepare("SELECT crt FROM col").get()!.crt;
  const schedules = db.prepare(`SELECT CAST(id AS TEXT) AS id, CAST(nid AS TEXT) AS nid,
    CAST(did AS TEXT) AS did, CAST(odid AS TEXT) AS odid, ord, type,
    json_array(type,queue,due,ivl,factor,reps,lapses,left,odue,flags,data) AS schedule
    FROM cards`);
  for (const row of schedules.iterate()) {
    const note = byNote.get(String(row.nid));
    const deck = paths.get(String(row.did));
    const original = String(row.odid) === "0" ? null : paths.get(String(row.odid));
    if (!note || deck === undefined || original === undefined)
      throw Error("Repair missing note or deck references before comparing.");
    const reference = cardKey({ note_guid: note.guid, card_ord: Number(row.ord) });
    const dayZero = row.type === 0 ? null : origin;
    const card = {
      note,
      reference,
      state: hash(JSON.stringify([deck, original, dayZero, row.schedule])),
    };
    note.cards++;
    byCard.set(String(row.id), card);
    cards.add(reference, card);
  }
  return { db, decks, notes, cards, byNote, byCard, fieldValues, noteTypes, presets };
}

export type Collection = ReturnType<typeof readCollection>;
