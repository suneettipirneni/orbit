import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { withAnkiMetadataRead } from "../src/node/package/live-metadata.ts";

test(
  "bundled SQLite collation matches every pinned Anki fold on a read-only WAL connection",
  {
    skip:
      process.platform !== "darwin" ||
      !existsSync(new URL(`../dist/orbit-unicase-${process.arch}.dylib`, import.meta.url)),
  },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "orbit-unicase-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "collection.sqlite");
    const writer = new DatabaseSync(path);
    try {
      writer.exec(
        "PRAGMA journal_mode=WAL; CREATE TABLE sample(name TEXT); INSERT INTO sample VALUES('Straße')",
      );
      await withAnkiMetadataRead(path, join(dir, "missing-scratch"), (db) => {
        const equal = db.prepare("SELECT ? = ? COLLATE unicase AS same");
        const folds = gunzipSync(
          readFileSync(new URL("../src/node/package/unicase-fold.txt.gz", import.meta.url)),
        )
          .toString("utf8")
          .trimEnd()
          .split("\n");
        for (const line of folds) {
          const [scalar, ...expansion] = Array.from(line);
          assert.equal(
            equal.get("1" + scalar + "2", "1" + expansion.join("") + "2")?.same,
            1,
            line,
          );
        }
        assert.equal(
          db.prepare("SELECT name FROM sample WHERE name='STRASSE' COLLATE unicase").get()?.name,
          "Straße",
        );
        assert.equal(
          db.prepare("SELECT char(65535) < char(65536) COLLATE unicase AS valid").get()?.valid,
          1,
        );
        assert.throws(() => db.exec("DELETE FROM sample"), /read.?only/i);
        assert.throws(() => db.loadExtension(path), /extension loading is not allowed/i);
      });
    } finally {
      writer.close();
    }
  },
);
