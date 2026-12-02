import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { zstdDecompressSync } from "node:zlib";
import { python } from "../../collection/test/legacy-engine.ts";
import { prepareDeckDatabase } from "../src/node/package/deck-database.ts";
import { enableSnapshotMetadataScans } from "../src/node/package/snapshot-collation.ts";
import { legacyDeck, legacyPreset } from "../src/node/package/schema11-metadata.ts";
import { exactJson, stringifyExact } from "../src/node/package/schema-protobuf.ts";

type Records = Record<string, Record<string, unknown>>;
function metadata(db: DatabaseSync, modern: boolean, table: "decks" | "deck_config") {
  if (modern) {
    const rows = db.prepare("select * from " + table + " not indexed order by id");
    rows.setReadBigInts(true);
    const convert = table === "decks" ? legacyDeck : legacyPreset;
    return Object.fromEntries(
      rows.all().map((row) => [String(row.id), exactJson(stringifyExact(convert(row)))]),
    );
  }
  const column = table === "decks" ? "decks" : "dconf";
  return exactJson(
    String(db.prepare("select " + column + " as val from col").get()!.val),
  ) as Records;
}

for (const variant of ["ordinary", "orphaned"]) {
  test(
    variant + " filtered decks, scheduling, presets and reviews match eight upstream exports",
    async (t) => {
      const dir = await mkdtemp(join(tmpdir(), "orbit-deck-scheduling-"));
      t.after(() => rm(dir, { recursive: true, force: true }));
      execFileSync(python, [
        join(import.meta.dirname, "fixtures/deck-scheduling-oracle.py"),
        dir,
        variant,
      ]);
      for (const legacy of [false, true]) {
        const modern = !legacy;
        const source = join(dir, modern ? "modern.sqlite" : "legacy.sqlite");
        for (const withScheduling of [false, true]) {
          for (const withDeckConfigs of [false, true]) {
            const stem = `expected-${+legacy}-${+withScheduling}-${+withDeckConfigs}`;
            const expected = join(dir, stem + ".sqlite");
            const bytes = await readFile(join(dir, stem));
            await writeFile(expected, modern ? zstdDecompressSync(bytes) : bytes);
            if (modern) {
              const tmp = new DatabaseSync(expected);
              enableSnapshotMetadataScans(tmp);
              tmp.close();
            }
            const oracle = new DatabaseSync(expected);
            const actual = join(dir, stem + "-actual.sqlite");
            await prepareDeckDatabase({
              databasePath: source,
              outputPath: actual,
              withScheduling,
              withDeckConfigs,
            });
            const db = new DatabaseSync(actual);
            try {
              if (modern) enableSnapshotMetadataScans(db);
              assert.deepEqual(
                db.prepare("select crt from col").get(),
                oracle.prepare("select crt from col").get(),
              );
              const offset = modern
                ? "select val from config where key='creationOffset'"
                : "select json_extract(conf, '$.creationOffset') from col";
              assert.deepEqual(db.prepare(offset).get(), oracle.prepare(offset).get());
              for (const table of ["notes", "cards", "revlog"]) {
                const sql = "select * from " + table + " order by id";
                assert.deepEqual(
                  db.prepare(sql).all(),
                  oracle.prepare(sql).all(),
                  stem + " " + table,
                );
              }
              for (const table of ["decks", "deck_config"] as const)
                assert.deepEqual(
                  metadata(db, modern, table),
                  metadata(oracle, modern, table),
                  stem + " " + table,
                );
            } finally {
              db.close();
              oracle.close();
            }
          }
        }
      }
    },
  );
}
