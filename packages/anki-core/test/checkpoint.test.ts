import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "../src/index.ts";

test("paired checkpoint spacing is connection-local and preserves full durability and custom host limits", (t) => {
  const root = mkdtempSync(join(tmpdir(), "orbit-checkpoint-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "collection.anki2");
  const key = randomBytes(32).toString("hex");
  for (const readers of [false, true]) {
    using db = openCollection(path, { create: !readers, allowSnapshotReaders: readers });
    const spacing = () => db.query("PRAGMA wal_autocheckpoint")[0][0];
    const attach = (secret: string) => db.invoke("OrbitSync", { action: "enable", key: secret });
    assert.equal(spacing(), 1000);
    if (readers) {
      assert.throws(() => attach(randomBytes(32).toString("hex")));
      assert.equal(spacing(), 1000);
    }
    attach(key);
    assert.equal(spacing(), 3072);
    assert.deepEqual(db.query("PRAGMA synchronous"), [[2]]);
    db.query("PRAGMA wal_autocheckpoint=512");
    attach(key);
    assert.equal(spacing(), 512);
  }
});
