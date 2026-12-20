import type { DatabaseSync } from "node:sqlite";
import { exactJson, stringifyExact } from "./schema-protobuf.ts";

interface StoredCard {
  /** Identifier for this stored card. */
  id: bigint;
  /** Deck identifier recorded on the card. */
  did: bigint;
  /** Home deck recorded before filtered study. */
  odid: bigint;
  /** Queue position or due time according to the card state. */
  due: bigint;
  /** Due value before moving into a filtered deck. */
  odue: bigint;
  /** Anki card type code. */
  type: bigint;
  /** Scheduling queue that currently owns this card. */
  queue: bigint;
  /** Extra scheduling data serialized by Anki. */
  data: string;
}
type CardData = Record<string, unknown>;
function parseData(text: string): CardData {
  if (!text || text === "{}") return {};
  try {
    const value = exactJson(text) as CardData;
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      (value.cd !== undefined && typeof value.cd !== "string")
    )
      return {};
    return value;
  } catch {
    return {};
  }
}

function unsigned(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff
    ? value
    : undefined;
}

// Anki writes rounded f32 values using their shortest round-tripping decimal.
function rounded(input: unknown, places: number) {
  if (typeof input !== "number" || !Number.isFinite(input)) return undefined;
  const scale = 10 ** places;
  const scaled = Math.fround(Math.fround(input) * scale);
  const fixed = Math.fround((Math.sign(scaled) * Math.round(Math.abs(scaled))) / scale);
  if (!Number.isFinite(fixed)) return null;
  for (let precision = 1; precision <= 9; precision++) {
    const candidate = Number(fixed.toPrecision(precision));
    if (Math.fround(candidate) === fixed) {
      const literal = Object.is(fixed, -0)
        ? "-0.0"
        : Number.isInteger(candidate) && Math.abs(candidate) < 1e16
          ? candidate.toFixed(1)
          : Math.abs(candidate) >= 1e16
            ? candidate.toExponential().replace("e+", "e")
            : String(candidate);
      return (JSON as JSON & { rawJSON(value: string): object }).rawJSON(literal);
    }
  }
  throw Error("Invalid card memory state.");
}

function exportData(data: CardData, scheduling: boolean) {
  const memory = scheduling && typeof data.s === "number" && typeof data.d === "number";
  const lrt = data.lrt;
  return stringifyExact({
    pos: scheduling ? unsigned(data.pos) : undefined,
    s: memory ? rounded(data.s, 4) : undefined,
    d: memory ? rounded(data.d, 3) : undefined,
    dr: rounded(data.dr, 2),
    decay: rounded(data.decay, 3),
    lrt:
      (typeof lrt === "bigint" && BigInt.asIntN(64, lrt) === lrt) ||
      (typeof lrt === "number" && Number.isSafeInteger(lrt))
        ? lrt
        : undefined,
    cd: typeof data.cd === "string" && data.cd !== "" && data.cd !== "{}" ? data.cd : undefined,
  });
}

export function updateCardScheduling(
  db: DatabaseSync,
  scheduling: boolean,
  filteredAllowed: boolean,
  nextPosition: number,
) {
  const cards = db.prepare("select id,did,odid,due,odue,type,queue,data from cards order by id");
  cards.setReadBigInts(true);
  const reset =
    db.prepare(`update cards set type=0,queue=0,due=?,ivl=0,factor=0,reps=0,lapses=0,flags=0,
    odue=case when odid!=0 then 0 else odue end,odid=0,data=? where id=?`);
  const preserve = db.prepare("update cards set data=? where id=?");
  const restore = db.prepare("update cards set data=?,odid=0,odue=0,due=?,queue=? where id=?");
  for (const card of cards.iterate() as unknown as Iterable<StoredCard>) {
    const fields = parseData(card.data);
    const data = exportData(fields, scheduling);
    if (!scheduling) {
      const last =
        card.type === 0n ? (card.odid > 0n ? card.odue : card.due) : unsigned(fields.pos);
      const position = BigInt.asIntN(32, BigInt(last ?? nextPosition++));
      reset.run(position, data, card.id);
    } else if (!filteredAllowed && card.odid > 0n) {
      const due = card.odue || card.due;
      let queue = card.queue;
      if (queue >= 0n)
        queue = card.type === 0n ? 0n : card.type === 2n ? 2n : due > 1_000_000_000n ? 1n : 3n;
      restore.run(data, due, queue, card.id);
    } else if (data !== card.data) preserve.run(data, card.id);
  }
}

export function updateNoteTags(db: DatabaseSync, scheduling: boolean) {
  const notes = db.prepare("select id,tags from notes where tags != ''");
  notes.setReadBigInts(true);
  const update = db.prepare("update notes set tags=? where id=?");
  for (const row of notes.iterate()) {
    let tags = String(row.tags)
      .split(/[ \u3000]+/u)
      .filter(Boolean);
    if (!scheduling) tags = tags.filter((tag) => !/^(marked|leech)$/i.test(tag));
    const joined = tags.length ? " " + tags.join(" ") + " " : "";
    if (joined !== row.tags) update.run(joined, row.id);
  }
}

export function updateReviewHistory(db: DatabaseSync, scheduling: boolean) {
  if (!scheduling) {
    db.exec("delete from revlog");
    return;
  }
  db.exec(`update revlog set ivl=cast(ivl as integer),lastIvl=cast(lastIvl as integer),
      time=case when typeof(time)='integer' and time between 0 and 4294967295 then time else 0 end,
      type=case when typeof(type)='integer' and (type & 255) between 0 and 5 then type & 255 else 0 end
    where typeof(ivl) != 'integer' or typeof(lastIvl) != 'integer'
       or typeof(time) != 'integer' or time not between 0 and 4294967295
       or typeof(type) != 'integer' or type not between 0 and 5`);
}
