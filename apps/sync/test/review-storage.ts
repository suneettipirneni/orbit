// Sample with the collection owner closed, before launch and after offline
// study. Opening a second connection during a grade could change the WAL
// checkpoint schedule and distort the interaction timings.
import { statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

export function reviewStorage(path: string) {
  const database = statSync(path).size;
  const wal = statSync(path + "-wal", { throwIfNoEntry: false })?.size ?? 0;
  using db = new DatabaseSync(path, { readOnly: true });
  // Measure what is actually stored. These are text bodies, not the
  // compressed HTTP representation. Indexes and receipts contribute
  // to the file sizes separately, so never add the two figures together.
  const row = db
    .prepare(
      "SELECT count(*) AS packets, coalesce(sum(octet_length(body)), 0) AS bytes FROM orbit_outbox",
    )
    .get()!;
  return { database, wal, packets: Number(row.packets), bodyBytes: Number(row.bytes) };
}
