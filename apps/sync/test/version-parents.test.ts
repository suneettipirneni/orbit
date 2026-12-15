import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.ts";

test("a batch cannot advance any card until every claimed parent is present", async (t) => {
  const { mac, phone, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const source = connect(mac);
  const reader = connect(phone);
  const cards = source.db.query("SELECT id FROM cards ORDER BY id").map(([id]) => id);
  assert.equal(cards.length, 3);

  // The batch depends on a different version of each flag. A reader
  // that checks just one parent could miss the prerequisite on card B.
  //
  //   card A    seed -> first ---------> batch
  //   card B    seed --------> second -> batch
  //   card C    seed ------------------> batch
  source.db.invoke("SetFlag", { cardIds: [cards[0]], flag: 1 });
  source.db.invoke("SetFlag", { cardIds: [cards[1]], flag: 2 });
  source.db.invoke("SetFlag", { cardIds: cards, flag: 3 });
  const { changes } = await source.exchange(AbortSignal.timeout(5000));
  assert.deepEqual(
    changes.map((c) => c.verdict),
    ["accepted", "accepted", "accepted"],
  );
  const [first, second, batch] = changes;
  const versions = () =>
    reader.db.query("SELECT resource,op FROM orbit_versions ORDER BY resource");
  const flags = () => reader.db.query("SELECT flags FROM cards ORDER BY id");
  reader.apply(1, first);
  const before = versions();

  // Deliver a genuine batch out of order. Even a valid encrypted
  // operation must roll back its receipt, every version and every flag.
  assert.throws(() => reader.apply(2, batch));
  assert.deepEqual(versions(), before);
  assert.deepEqual(flags(), [[1], [0], [0]]);
  assert.deepEqual(reader.status(), { cursor: 1, pending: 0, conflicts: 0 });

  reader.apply(2, second);
  reader.apply(3, batch);
  assert.deepEqual(flags(), [[3], [3], [3]]);
  assert.deepEqual(
    versions().map(([, id]) => id),
    [batch.id, batch.id, batch.id],
  );
  assert.deepEqual(reader.status(), { cursor: 3, pending: 0, conflicts: 0 });
});
