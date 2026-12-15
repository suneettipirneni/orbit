// Migration runs on disposable copies. Use the same study identity as the
// live engine, but never enable capture on the original Anki profile.
import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCollection } from "@orbit/anki-core";
import { auth, syncProfile } from "../sync/profile.ts";
import { readStudySeed } from "../study-set-storage.ts";
import { checkSnapshotSchema, collectionTables, projectPreferences } from "./seed.ts";
import { inspectReplica } from "./inspect.ts";
import { enableSnapshotMetadataScans } from "@orbit/anki-renderer/node/snapshot";

// Raw SQLite files legitimately differ after VACUUM, installing capture,
// and stripping private preferences. Hash the portable records in a stable
// order. Include every review and scheduler field, even for deleted cards.
// SQLite integers can exceed JS's safe range, so serialize them losslessly.
function inventory(path: string) {
  using db = new DatabaseSync(path, { allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  enableSnapshotMetadataScans(db);
  const hash = createHash("sha256");
  const counts: Record<string, number> = {};
  let unsent = 0;
  for (const table of collectionTables) {
    const columns = table === "col" ? "crt,ver" : "*";
    const fields = db.prepare("PRAGMA table_info(" + table + ")").all();
    const keys = fields.filter((c) => c.pk).sort((a, b) => Number(a.pk) - Number(b.pk));
    const order = (keys.length ? keys : fields)
      .map((c) => '"' + String(c.name).replaceAll('"', '""') + '" COLLATE BINARY')
      .join(",");
    const rows = db.prepare(
      "SELECT " + columns + " FROM " + table + " NOT INDEXED ORDER BY " + order,
    );
    rows.setReadBigInts(true);
    hash.update(table);
    counts[table] = 0;
    for (const row of rows.iterate()) {
      hash.update(
        JSON.stringify(row, (_, v) => (typeof v === "bigint" ? ["integer", String(v)] : v)),
      );
      counts[table]++;
      if (row.usn === -1n) unsent++;
    }
  }
  return {
    notes: counts.notes,
    cards: counts.cards,
    reviews: counts.revlog,
    decks: counts.decks,
    unsent,
    checksum: hash.digest("hex"),
  };
}

type Member = { note_guid: string; card_ord: number };
type Shelf = { id: string; name: string; refs: Member[]; deletedAt?: number }[];
function shelfDigest(sets: Shelf) {
  const rows = sets
    .filter((s) => !s.deletedAt)
    .map((s) =>
      JSON.stringify([
        s.id,
        s.name,
        s.refs.map((r) => JSON.stringify([r.note_guid, r.card_ord])).sort(),
      ]),
    );
  return createHash("sha256").update(JSON.stringify(rows.sort())).digest("hex");
}

export async function migrationInventory(
  folder: string,
  mode: { paired: true } | { paired: false; afterSync?: string },
) {
  const path = join(folder, "collection.anki2");
  checkSnapshotSchema(path, mode.paired);
  let sets: Shelf;
  {
    using core = openCollection(path);
    const state = inspectReplica(core);
    if (
      state.state !== (mode.paired ? "paired" : "local") ||
      core.query("PRAGMA quick_check")[0]?.[0] !== "ok"
    )
      throw Error("Unexpected or damaged migration collection.");
    if (mode.paired) {
      sets = core.invoke<{ sets: Shelf }>("OrbitSync", { action: "studySets", refs: true }).sets;
    } else {
      if (mode.afterSync) {
        // A status probe can never authorize an upload or full replacement.
        // Resolve a pending choice in the existing UI with its backup guard.
        // Anki treats ls=0 as never synced and can report no changes
        // when the remote modification timestamp happens to match.
        const [[clean]] = core.query("SELECT ls>0 AND mod<=ls AND scm<=ls FROM col");
        if (!clean)
          throw Error("Finish Anki sync and resolve any full sync decision before migrating.");
        const prefs = syncProfile(
          join(mode.afterSync, "collection.anki2"),
          basename(mode.afterSync),
        ).read();
        const { required } = await core.invokeAsync<{ required: string }>(
          "SyncStatus",
          auth(prefs),
        );
        if (required !== "NO_CHANGES")
          throw Error("Finish Anki sync and resolve any full sync decision before migrating.");
      }
      sets = readStudySeed(path, Number(core.query("SELECT crt FROM col")[0][0]));
    }
  }
  if (!mode.paired) projectPreferences(path);
  return { ...inventory(path), sets: sets.length, shelf: shelfDigest(sets) };
}
