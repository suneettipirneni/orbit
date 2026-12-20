import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki-core";
import { cardKey, type CardRef, type ChangeField } from "@orbit/contracts";

type Values = Partial<Record<ChangeField, string>>;
type Snapshot = Map<string, { ref: CardRef; values: Values; name: string }>;
export const absent = "∅";
function excerpt(value: string) {
  if (value.length <= 320) return value;
  return (
    value.slice(0, 310) + "… [" + createHash("sha256").update(value).digest("hex").slice(0, 8) + "]"
  );
}
export function deckSnapshot(core: CoreCollection) {
  const rows: Snapshot = new Map();
  for (const [id, path] of core.query("SELECT id,name FROM decks")) {
    const ref = { note_guid: String(id), card_ord: -1 };
    const name = String(path).replaceAll("\x1f", " › ");
    rows.set(cardKey(ref), { ref, name, values: { "Deck name": name } });
  }
  return rows;
}
const flags = ["None", "Red", "Orange", "Green", "Blue", "Pink", "Turquoise", "Purple"];
const state = (queue: number) => (queue === -1 ? "Suspended" : queue < 0 ? "Buried" : "Active");

// State and flag batches can cover an entire deck. Read only the changed column
// and identity, keeping note text and tag lists out of these snapshots.
export function snapshot(core: CoreCollection, ids: unknown[], notes: boolean, method: string) {
  const cards: Snapshot = new Map();
  if (!ids.length) return cards;
  if (
    ["SetFlag", "RestoreBuriedAndSuspendedCards", "BuryOrSuspendCards", "ApplyStudySet"].includes(
      method,
    )
  ) {
    const flag = method === "SetFlag";
    for (const [id, guid, ord, value] of core.query(
      `SELECT c.id,n.guid,c.ord,${flag ? "c.flags & 7" : "c.queue"} FROM cards c JOIN notes n ON n.id=c.nid
        WHERE c.id IN (SELECT value FROM json_each(?))`,
      [JSON.stringify(ids)],
    )) {
      const ref = { note_guid: String(guid), card_ord: Number(ord) };
      cards.set(String(id), {
        ref,
        values: flag ? { Flag: flags[Number(value)] } : { State: state(Number(value)) },
        name: "",
      });
    }
    return cards;
  }
  for (const [
    id,
    guid,
    ord,
    queue,
    flag,
    deck,
    tags,
    due,
    ivl,
    reps,
    type,
    sort,
    fields,
    noteType,
    names,
    lapses,
  ] of core.query(
    `SELECT c.id,n.guid,c.ord,c.queue,c.flags & 7,d.name,n.tags,
        CASE WHEN c.odid THEN c.odue ELSE c.due END,c.ivl,c.reps,c.type,substr(n.sfld,1,180),${notes ? `n.flds,(select name from notetypes where id=n.mid),(SELECT json_group_array(name) FROM (SELECT name FROM fields WHERE ntid=n.mid ORDER BY ord))` : "NULL,NULL,NULL"},c.lapses
       FROM cards c JOIN notes n ON n.id=c.nid LEFT JOIN decks d ON d.id=coalesce(nullif(c.odid,0),c.did)
       WHERE ${notes ? "c.nid" : "c.id"} IN (SELECT value FROM json_each(?))`,
    [JSON.stringify(ids)],
  )) {
    const schedule =
      Number(type) === 0
        ? "Position " + due
        : (Number(due) > 1e9 ? new Date(Number(due) * 1000).toLocaleString() : "Day " + due) +
          " · " +
          ivl +
          "d";
    const ref = { note_guid: String(guid), card_ord: Number(ord) };
    const values: Values = {
      State: state(Number(queue)),
      Flag: flags[Number(flag)],
      Deck: String(deck ?? "").replaceAll("\x1f", " › "),
      Tags: String(tags).trim().split(/\s+/).sort().join(" ") || "None",
      Schedule: schedule,
      Reviews: String(reps),
      Lapses: String(lapses),
    };
    if (notes) {
      values["Note type"] = String(noteType);
      const labels: string[] = JSON.parse(String(names));
      String(fields)
        .split("\x1f")
        .forEach((value, i) => {
          values[`Field · ${labels[i] ?? i + 1}`] = excerpt(value);
        });
    }
    cards.set(cardKey(ref), { ref, values, name: String(sort) || "Card " + id });
  }
  return cards;
}
