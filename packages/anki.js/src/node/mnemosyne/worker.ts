import { writeFile } from "node:fs/promises";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
import { parentPort, workerData } from "node:worker_threads";
import type { PrepareMnemosyneImportOptions } from "./index.ts";
import { foreignType, noteType, noteFields, type MnemosyneType } from "./notetypes.ts";

type CardRow = Record<string, SQLOutputValue>;
type Entry = { ordinal: bigint; view: string; row: CardRow };
type Fact = { fields: Map<string, unknown>; cards: Entry[] };

function gather(path: string) {
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    // BEGIN pins all three queries to the same snapshot, including committed WAL frames.
    db.exec("PRAGMA trusted_schema=off; PRAGMA query_only=on; BEGIN");
    if (
      typeof db.prepare("SELECT value FROM global_variables WHERE key='version'").get()?.value !==
      "string"
    )
      throw Error("The database has no Mnemosyne version.");
    const facts = new Map<bigint, Fact>();
    const fields = db.prepare(
      "SELECT _id,key,value FROM facts,data_for_fact WHERE facts._id=data_for_fact._fact_id",
    );
    fields.setReadBigInts(true);
    for (const row of fields.iterate()) {
      const id = row._id as bigint;
      let fact = facts.get(id);
      if (!fact) {
        fact = { fields: new Map(), cards: [] };
        facts.set(id, fact);
      }
      fact.fields.set(String(row.key), row.value);
    }
    const cards = db.prepare(`SELECT _fact_id,fact_view_id,tags,next_rep,last_rep,easiness,
      acq_reps + ret_reps AS reps,lapses FROM cards`);
    cards.setReadBigInts(true);
    for (const row of cards.iterate()) {
      const fact = facts.get(row._fact_id as bigint);
      if (!fact) throw Error("Mnemosyne card references a missing fact: " + row._fact_id);
      const view = row.fact_view_id;
      if (typeof view !== "string") throw Error("Missing Mnemosyne fact view ID.");
      const suffix = view.slice(view.lastIndexOf(".") + 1).trim();
      if (!/^[+-]?\d(?:_?\d)*$/u.test(suffix))
        throw Error("Fact view id '" + view + "' has unknown format");
      fact.cards.push({ ordinal: BigInt(suffix.replaceAll("_", "")), view, row });
    }
    db.exec("COMMIT");
    return facts;
  } finally {
    db.close();
  }
}

function numeric(value: SQLOutputValue, key: string) {
  if (typeof value !== "number" && typeof value !== "bigint")
    throw Error("Invalid Mnemosyne " + key);
  const result = Number(value);
  if (!Number.isFinite(result) || (typeof value === "bigint" && !Number.isSafeInteger(result)))
    throw Error("Invalid Mnemosyne " + key);
  return result;
}
function note(id: bigint, fact: Fact, used: Set<MnemosyneType>) {
  fact.cards.sort((a, b) => (a.ordinal < b.ordinal ? -1 : a.ordinal > b.ordinal ? 1 : 0));
  const type = noteType(id, fact.cards[0]?.view);
  used.add(type);
  const tags: string[] = [];
  const cards = [];
  for (const { row } of fact.cards) {
    if (row.tags) {
      if (typeof row.tags !== "string") throw Error("Invalid Mnemosyne tags.");
      for (const tag of row.tags.split(", ")) tags.push(tag.replace(/[ \u3000]/gu, "_"));
    }
    if (row.last_rep === -1n || row.last_rep === -1) continue;
    const last = numeric(row.last_rep, "last repetition");
    const next = numeric(row.next_rep, "next repetition");
    cards.push({
      due: Math.trunc(next),
      interval: Math.max(1, Math.floor((next - last) / 86400)),
      ease_factor: numeric(row.easiness, "easiness"),
      reps: numeric(row.reps, "repetitions"),
      lapses: numeric(row.lapses, "lapses"),
    });
  }
  return {
    fields: noteFields(type, fact.fields),
    tags,
    notetype: "Mnemosyne-" + type,
    deck: "",
    cards,
  };
}

function* jsonChunks(facts: Map<bigint, Fact>, deckId: number) {
  const used = new Set<MnemosyneType>();
  let chunk = '{"notes":[';
  let separator = "";
  for (const [id, fact] of facts) {
    chunk += separator + JSON.stringify(note(id, fact, used));
    separator = ",";
    if (chunk.length >= 65536) {
      yield chunk;
      chunk = "";
    }
  }
  yield (
    chunk +
    '],"notetypes":' +
    JSON.stringify(Array.from(used, foreignType)) +
    ',"default_deck":' +
    deckId +
    "}"
  );
}

const { databasePath, outputPath, deckId } = workerData as PrepareMnemosyneImportOptions;
const facts = gather(databasePath);
await writeFile(outputPath, jsonChunks(facts, deckId), { flag: "wx", mode: 0o600 });
parentPort!.postMessage({ notes: facts.size });
