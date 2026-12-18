// Storage owns transaction boundaries. The native and Worker builds share
// the Rust marker registry, fragment validation and conflict decisions.
import module from "../dist/orbit_sync_bg.wasm";
import { initSync, decide, fragment, current_protocol } from "../dist/orbit_sync.js";
import { requireThat } from "./common";

initSync({ module });
export const currentProtocol = current_protocol();
type Piece = {
  id: string;
  part: number;
  total: number;
  offset: number;
  range: string;
  header: number | null;
};

export function resolve(sql: SqlStorage, id: string, body: string, protocol: number) {
  requireThat(!sql.exec("SELECT 1 FROM transfers WHERE id=?", id).toArray().length, 409);
  const piece = fragment(id, body, protocol);
  let total = body.length;
  let logical = id;
  if (piece) {
    const part: Piece = JSON.parse(piece);
    total = part.total;
    logical = part.id;
    // A sender may retry a previously unfragmented operation. No new
    // position belongs to a duplicate of an already committed change.
    if (part.part === 0) {
      if (
        sql.exec("SELECT 1 FROM changes WHERE stream='changes' AND id=?", logical).toArray().length
      )
        return null;
      requireThat(
        sql.exec("INSERT OR IGNORE INTO transfers VALUES(?,?,0,?)", logical, total, part.header)
          .rowsWritten,
        409,
      );
    }
    const row = sql
      .exec(
        "UPDATE transfers SET next=next+1 WHERE id=? AND total=? AND next=? RETURNING size",
        logical,
        total,
        part.part,
      )
      .toArray()[0];
    requireThat(row, 409);
    const length = Number(row.size);
    const prefix = part.range.slice(0, Math.max(0, length - part.offset));
    if (prefix) sql.exec("INSERT INTO headers VALUES(?,?,?)", logical, part.part, prefix);
    if (part.offset + part.range.length < total) return { verdict: "staged", logical: id };
    // Never hold the complete encrypted import in the isolate. Only its
    // public header is needed when the last fragment commits.
    body = sql
      .exec("SELECT prefix FROM headers WHERE id=? ORDER BY part", logical)
      .toArray()
      .map((r) => r.prefix)
      .join("");
    requireThat(body.length === length, 409);
    sql.exec("DELETE FROM headers WHERE id=?", logical);
  }
  const verdict = decide(
    logical,
    body,
    protocol,
    total,
    (key: string) => sql.exec("SELECT op FROM versions WHERE resource=?", key).toArray()[0]?.op,
    (key: string, value: string) => {
      sql.exec("INSERT OR REPLACE INTO versions VALUES(?,?)", key, value);
    },
  );
  return { verdict, logical };
}
