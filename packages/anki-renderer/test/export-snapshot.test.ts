import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { snapshotAnkiDatabase } from "../src/node/index.ts";

test("a live WAL snapshot contains committed pages and excludes the writer's open transaction", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-wal-export-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const db = new DatabaseSync(path);
  try {
    db.exec(`pragma journal_mode=wal; pragma wal_autocheckpoint=0;
      create table col(ver); insert into col values(18);
      create table notes(value); insert into notes values('committed');
      begin immediate; update notes set value='edited';`);
    const before = join(dir, "before.sqlite");
    await snapshotAnkiDatabase(path, before);
    db.exec("commit");
    const after = join(dir, "after.sqlite");
    await snapshotAnkiDatabase(path, after);
    await assert.rejects(snapshotAnkiDatabase(path, before), { code: "EEXIST" });
    for (const [snapshot, expected] of [
      [before, "committed"],
      [after, "edited"],
    ]) {
      const copy = new DatabaseSync(snapshot, { readOnly: true });
      try {
        assert.equal(copy.prepare("select value from notes").get()?.value, expected);
      } finally {
        copy.close();
      }
    }
  } finally {
    db.close();
  }
});
