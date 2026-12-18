import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { fixture, grade } from "./fixture.ts";

// The outbox contains row images encoded against a particular schema.
// A schema change needs its own migration of pending edits, shadows and
// receipts. Anki's ordinary file conversion cannot do that work for us.
test("a downgrade request leaves the paired handle usable and the offline grade intact", (t) => {
  const { mac, connect } = fixture(t);
  const owner = connect(mac);
  grade(owner.db, "easy");
  const pending = owner.pending();
  assert.throws(
    () => owner.db.invoke("CloseCollection", { downgradeToSchema11: true }),
    /Orbit Sync/,
  );
  assert.deepEqual(owner.db.query("SELECT ver FROM col"), [[18]]);
  assert.deepEqual(owner.pending(), pending);
  owner.db.close();
  assert.deepEqual(connect(mac).pending(), pending);
});

test("opening an older paired schema fails before rewriting any pending history", (t) => {
  const { mac, connect } = fixture(t);
  const owner = connect(mac);
  grade(owner.db, "good");
  const pending = owner.pending();
  const path = owner.db.databasePath;
  owner.db.close();
  // Simulate a restore of a replica whose schema marker predates the
  // supported version. No host has installed its capture hook at open.
  {
    using broken = new DatabaseSync(path);
    broken.exec("UPDATE col SET ver=17");
  }
  assert.throws(() => {
    openCollection(path).close();
  }, /Orbit Sync/);
  {
    using broken = new DatabaseSync(path);
    assert.equal(broken.prepare("SELECT ver FROM col").get()?.ver, 17);
    broken.exec("UPDATE col SET ver=18");
  }
  assert.deepEqual(connect(mac).pending(), pending);
});

test("an ordinary local file still supports Anki downgrade and automatic upgrade", (t) => {
  const { mac } = fixture(t);
  const path = join(mac, "unpaired.anki2");
  const local = openCollection(path, { create: true });
  local.invoke("CloseCollection", { downgradeToSchema11: true });
  {
    using stored = new DatabaseSync(path, { readOnly: true });
    assert.equal(stored.prepare("SELECT ver FROM col").get()?.ver, 11);
  }
  using reopened = openCollection(path);
  assert.deepEqual(reopened.query("SELECT ver FROM col"), [[18]]);
});
