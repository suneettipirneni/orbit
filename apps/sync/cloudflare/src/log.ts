import { checkpoint } from "../dist/orbit_sync.js";
import { requireThat } from "./common";
import { resolve, currentProtocol } from "./versions";
import type { Blobs } from "./blobs";

export type Stream = "changes" | "media";
export type Exchange = {
  protocol: number | null;
  cursor: number;
  wait: boolean;
  packets: { id: string; body: string }[];
  checkpoint: string | null;
  receipt: { cursor: number; checkpoint: string } | null;
};
const zero = "0".repeat(64);

export function install(sql: SqlStorage) {
  sql.exec(`CREATE TABLE changes(stream TEXT, cursor INTEGER, id TEXT, digest TEXT, body TEXT, size INTEGER,
      verdict TEXT, checkpoint TEXT, PRIMARY KEY(stream,cursor), UNIQUE(stream,id));
    CREATE TABLE versions(resource TEXT PRIMARY KEY,op TEXT);
    CREATE TABLE transfers(id TEXT PRIMARY KEY,total INTEGER,next INTEGER,size INTEGER);
    CREATE TABLE headers(id TEXT,part INTEGER,prefix TEXT,PRIMARY KEY(id,part));
    CREATE TABLE format(minimum INTEGER);
    INSERT INTO format VALUES(2);`);
}

export function head(sql: SqlStorage, stream: Stream) {
  const row = sql
    .exec(
      "SELECT cursor,checkpoint FROM changes WHERE stream=? ORDER BY cursor DESC LIMIT 1",
      stream,
    )
    .toArray()[0];
  return { cursor: Number(row?.cursor ?? 0), checkpoint: String(row?.checkpoint ?? zero) };
}

export function compatible(sql: SqlStorage, stream: Stream, input: Exchange) {
  const { protocol } = input;
  requireThat(
    stream === "media"
      ? protocol === null
      : protocol !== null &&
          protocol >= Number(sql.exec("SELECT minimum FROM format").one().minimum) &&
          protocol <= currentProtocol,
    426,
  );
}

function check(
  sql: SqlStorage,
  stream: Stream,
  cursor: number,
  checkpoint: string | null,
  tip: number,
) {
  if (!checkpoint) {
    requireThat(cursor <= tip, 409);
    return;
  }
  const actual =
    cursor === 0
      ? zero
      : sql
          .exec("SELECT checkpoint FROM changes WHERE stream=? AND cursor=?", stream, cursor)
          .toArray()[0]?.checkpoint;
  requireThat(checkpoint === actual, 412);
}

// One Durable Object transaction, with no network awaits. The version
// read by packet N includes packet N-1. Any error rolls both back.
//
//   R2 PUT -> [ grant check -> deduplicate -> decide -> append ] -> wake
//              ^                   SQLite transaction          ^
//   long poll and R2 reads happen outside this bracket
export function append(
  sql: SqlStorage,
  stream: Stream,
  input: Exchange,
  objects: Awaited<ReturnType<Blobs["stage"]>>[],
) {
  compatible(sql, stream, input);
  const tip = head(sql, stream);
  check(sql, stream, input.cursor, input.checkpoint, tip.cursor);
  if (input.receipt) check(sql, stream, input.receipt.cursor, input.receipt.checkpoint, tip.cursor);
  const before = tip.cursor;
  for (const [index, { id, body }] of input.packets.entries()) {
    const { key, inline } = objects[index];
    const prior = sql
      .exec("SELECT digest FROM changes WHERE stream=? AND id=?", stream, id)
      .toArray()[0];
    if (prior) {
      requireThat(prior.digest === key, 409);
      continue;
    }
    const decision =
      input.protocol === null
        ? { logical: id, verdict: null }
        : resolve(sql, id, body, input.protocol);
    if (!decision) continue;
    tip.checkpoint = checkpoint(tip.checkpoint, id, decision.logical);
    sql.exec(
      "INSERT INTO changes VALUES(?,?,?,?,?,?,?,?)",
      stream,
      ++tip.cursor,
      id,
      key,
      inline,
      body.length,
      decision.verdict,
      tip.checkpoint,
    );
  }
  if (tip.cursor > before && input.protocol !== null)
    sql.exec("UPDATE format SET minimum=?", input.protocol);
  return { tip, changed: tip.cursor > before };
}

export async function page(
  sql: SqlStorage,
  stream: Stream,
  input: Exchange,
  tip: ReturnType<typeof head>,
  delta: boolean,
  blobs: Blobs,
) {
  const submitted = new Set(delta ? input.packets.map((p) => p.id) : []);
  const rows = sql.exec(
    `SELECT cursor,id,digest,body,size,verdict,checkpoint FROM changes
    WHERE stream=? AND cursor>? AND cursor<=? ORDER BY cursor LIMIT ?`,
    stream,
    input.cursor,
    tip.cursor,
    delta ? 256 : 64,
  );
  const selected = [];
  let bytes = 0;
  let budget = delta ? 524288 : 262144;
  for (const row of rows) {
    const size = Number(row.size);
    if (size > 240 * 1024) budget = 262144;
    if (bytes && bytes + size > budget) break;
    selected.push(row);
    bytes += size;
  }
  const changes = await Promise.all(
    selected.map(async (row) => {
      const id = String(row.id);
      const entry = { cursor: row.cursor, id, verdict: row.verdict ?? undefined };
      if (submitted.has(id)) return { ...entry, echo: true };
      const body = row.body ?? (await blobs.get("log", String(row.digest))).toString("hex");
      return { ...entry, body };
    }),
  );
  const checkpoints = input.checkpoint
    ? { head: tip.checkpoint, end: selected.at(-1)?.checkpoint ?? input.checkpoint }
    : undefined;
  return { head: tip.cursor, changes, checkpoints, delta: delta ? 1 : undefined };
}
