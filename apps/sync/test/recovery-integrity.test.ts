import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fixture } from "./fixture.ts";

test("a damaged rebuild cannot pass final verification even with an empty queue", (t) => {
  const { mac, phone, connect } = fixture(t);
  // A retry ticket belongs to this device alone. It should cross into
  // the new collection only if the final database check succeeds.
  const original = connect(phone);
  original.db.query(
    "INSERT INTO orbit_grade_commands(ticket,stamp,cid,rating,step,op) VALUES ('offline',1,1,4,1,'grade')",
  );
  original.db.close();
  copyFileSync(join(phone, "collection.anki2"), join(mac, "stranded.sqlite"));
  const { db } = connect(mac);
  db.invoke("OrbitSync", { action: "beginRecovery" });

  // Simulate damage after checking the downloaded seed. SQLite can still
  // read the entire queue, so counting unconfirmed operations cannot catch it.
  db.query("CREATE TABLE damaged (value INTEGER CHECK(value > 0))");
  db.query("PRAGMA ignore_check_constraints = ON");
  db.query("INSERT INTO damaged VALUES (0)");
  db.query("PRAGMA ignore_check_constraints = OFF");
  assert.match(String(db.query("PRAGMA main.quick_check")[0][0]), /damaged/);
  const finish = () => db.invoke("OrbitSync", { action: "finishRecovery" });
  const tickets = () => db.query("SELECT ticket FROM main.orbit_grade_commands");
  assert.throws(finish, /Recovered collection failed verification/);
  assert.deepEqual(tickets(), []);

  // Failure must roll back the whole finish step, including dropping the
  // recovery queue. Repair the synthetic fault and retry on this connection.
  db.query("DROP TABLE damaged");
  assert.deepEqual(finish(), {});
  assert.deepEqual(tickets(), [["offline"]]);
});
