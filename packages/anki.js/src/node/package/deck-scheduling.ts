import type { DatabaseSync } from "node:sqlite";
import { exactJson, Proto, stringifyExact } from "./schema-protobuf.ts";
import {
  updateCardScheduling,
  updateNoteTags,
  updateReviewHistory,
} from "./deck-scheduling-cards.ts";
import { normalKind, omitFields } from "./deck-scheduling-proto.ts";

export interface DeckSchedulingOptions {
  /** Preserve scheduling information in the package. */
  withScheduling: boolean;
  /** Include deck preset definitions in the package. */
  withDeckConfigs: boolean;
}
type LegacyRecord = Record<string, unknown>;
type LegacyRecords = Record<string, LegacyRecord>;
type DeckKinds = Map<bigint, boolean>;
const fsrsParams = new Set([3, 5, 6]);
const studyLimits = [2, 3, 6, 7, 8, 9];

function sourcePosition(raw: unknown) {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 0xffff_ffff
    ? raw
    : 0;
}

function supportsFilteredDecks(db: DatabaseSync, kinds: DeckKinds) {
  const decks = db.prepare("select distinct did, odid from cards");
  decks.setReadBigInts(true);
  for (const { did, odid } of decks.iterate()) {
    if (odid === 0n && kinds.get(did as bigint) === false) continue;
    if (odid !== 1n && !kinds.has(odid as bigint)) return false;
  }
  return true;
}

function updateModernDecks(db: DatabaseSync, options: DeckSchedulingOptions) {
  const decks = db.prepare(
    "select id, kind from decks where id in (select id from temp.export_decks)",
  );
  decks.setReadBigInts(true);
  const entries = decks
    .all()
    .map((row) => ({ id: row.id as bigint, kind: new Proto(row.kind as Uint8Array) }));
  const allowed = supportsFilteredDecks(
    db,
    new Map(entries.map(({ id, kind }) => [id, kind.has(2)])),
  );
  const used = new Set<bigint>();
  const omitted = new Set(options.withScheduling ? [] : studyLimits);
  if (!options.withDeckConfigs) omitted.add(1);
  const replace = db.prepare("update decks set kind=? where id=?");
  for (const { id, kind } of entries) {
    if (kind.has(1)) {
      const payload = kind.bytes(1);
      if (options.withDeckConfigs) used.add(new Proto(payload).id(1));
      if (omitted.size) {
        const overrides = options.withDeckConfigs ? [] : [Buffer.from([8, 1])];
        replace.run(normalKind(Buffer.concat([...overrides, omitFields(payload, omitted)])), id);
      }
    } else if (!options.withScheduling || !allowed)
      replace.run(normalKind(Buffer.from([8, 1])), id);
  }
  if (!options.withScheduling)
    db.exec("update decks set common=x'' where id in (select id from temp.export_decks)");
  const from = db.prepare("select config from src.deck_config where id=?");
  const copy = db.prepare(
    "insert or replace into deck_config select * from src.deck_config where id=?",
  );
  const clearFsrs = db.prepare("update deck_config set config=? where id=?");
  for (const id of used) {
    const original = from.get(id);
    if (!original) throw Error("The selected deck preset no longer exists.");
    copy.run(id);
    if (!options.withScheduling)
      clearFsrs.run(omitFields(original.config as Uint8Array, fsrsParams), id);
  }
  // Invalid or absent config values use u32::default() in Anki.
  const config = db
    .prepare(
      "select cast(val as text) as val from src.config where key='nextPos' and json_valid(cast(val as text))",
    )
    .get();
  return { allowed, position: config ? sourcePosition(JSON.parse(String(config.val))) : 0 };
}

function normalDeck(deck: LegacyRecord, resetStudy: boolean) {
  const fields: LegacyRecord = {
    ...deck,
    dyn: 0,
    desc: "",
    conf: 1,
    extendNew: 0,
    extendRev: 0,
    reviewLimit: null,
    newLimit: null,
    reviewLimitToday: null,
    newLimitToday: null,
    desiredRetention: null,
  };
  for (const key of [
    "resched",
    "terms",
    "separate",
    "delays",
    "previewDelay",
    "previewHardSecs",
    "previewGoodSecs",
    "previewAgainSecs",
  ])
    delete fields[key];
  if (!resetStudy) return fields;
  return clearStudy(fields);
}

function clearStudy(deck: LegacyRecord): LegacyRecord {
  // Reset the entire protobuf common record, including any add-on keys it held.
  return {
    id: deck.id,
    mod: deck.mod,
    usn: deck.usn,
    name: deck.name,
    dyn: 0,
    collapsed: false,
    browserCollapsed: false,
    newToday: [0, 0],
    revToday: [0, 0],
    lrnToday: [0, 0],
    timeToday: [0, 0],
    conf: deck.conf,
    desc: deck.desc ?? "",
    md: deck.md || undefined,
    extendNew: 0,
    extendRev: 0,
    reviewLimit: null,
    newLimit: null,
    reviewLimitToday: null,
    newLimitToday: null,
    desiredRetention: deck.desiredRetention ?? null,
  };
}

function updateLegacyDecks(db: DatabaseSync, options: DeckSchedulingOptions) {
  const main = db.prepare("select decks,dconf from col").get()!;
  const source = db.prepare("select dconf,conf from src.col").get()!;
  const decks = exactJson(String(main.decks)) as LegacyRecords;
  const output = exactJson(String(main.dconf)) as LegacyRecords;
  const presets = exactJson(String(source.dconf)) as LegacyRecords;
  const config = exactJson(String(source.conf)) as LegacyRecord;
  const gathered = db.prepare("select id from temp.export_decks");
  gathered.setReadBigInts(true);
  const kinds: DeckKinds = new Map();
  for (const row of gathered.iterate()) {
    const deck = decks[String(row.id)];
    if (deck) kinds.set(row.id as bigint, Boolean(Number(deck.dyn)));
  }
  const allowed = supportsFilteredDecks(db, kinds);
  for (const [id, filtered] of kinds) {
    let deck = decks[String(id)];
    if (!filtered) {
      if (options.withDeckConfigs) {
        const key = String(deck.conf),
          preset = presets[key];
        if (!preset) throw Error("The selected deck preset no longer exists.");
        output[key] = options.withScheduling
          ? preset
          : { ...preset, fsrsWeights: [], fsrsParams5: [], fsrsParams6: [] };
      } else deck = { ...deck, conf: 1 };
      if (!options.withScheduling) deck = clearStudy(deck);
    } else if (!options.withScheduling || !allowed)
      deck = normalDeck(deck, !options.withScheduling);
    decks[String(id)] = deck;
  }
  db.prepare("update col set decks=?,dconf=?").run(stringifyExact(decks), stringifyExact(output));
  return { allowed, position: sourcePosition(config.nextPos) };
}

/** Main holds the selected notes, sibling cards and decks. src is the snapshot;
 * temp.export_decks holds only the decks gathered from that snapshot. */
export function applyDeckScheduling(db: DatabaseSync, options: DeckSchedulingOptions) {
  const modern = db
    .prepare("select 1 from sqlite_schema where type='table' and name='decks'")
    .get();
  const { allowed, position } = modern
    ? updateModernDecks(db, options)
    : updateLegacyDecks(db, options);
  updateCardScheduling(db, options.withScheduling, allowed, position);
  updateNoteTags(db, options.withScheduling);
  updateReviewHistory(db, options.withScheduling);
}
