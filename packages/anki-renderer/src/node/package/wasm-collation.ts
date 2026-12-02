import type { Database, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { deckFold } from "./deck-collation.ts";

export function registerAnkiCollation(sqlite: Sqlite3Static, db: Database) {
  const { capi, wasm } = sqlite;
  const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
  db.checkRc(
    capi.sqlite3_create_collation_v2(
      db,
      "unicase",
      capi.SQLITE_UTF8,
      0,
      (_ctx, na, pa, nb, pb) => {
        const heap = wasm.heap8u();
        const left = deckFold(utf8.decode(heap.subarray(pa, pa + na)));
        const right = deckFold(utf8.decode(heap.subarray(pb, pb + nb)));
        // UTF-8 byte order matches Rust's Unicode scalar sequence ordering.
        return Buffer.compare(Buffer.from(left), Buffer.from(right));
      },
      0,
    ),
  );
}
