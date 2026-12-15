import assert from "node:assert/strict";
import test from "node:test";
import { answer, studySeed } from "./backlog-fixture.ts";
import { fixture } from "./fixture.ts";

// The working deck is Default. Remote grades in Astronomy::Planets can
// advance the library and revlog while the issued Default turn stays put.
// When studying Astronomy itself, child grades can change its daily limit.
for (const active of ["Default", "Astronomy", "Planets"]) {
  test("replaying nested deck grades while studying " + active, async (t) => {
    const { mac, phone, connect, startRelay, config } = fixture(t);
    config.url = (await startRelay()).url;
    studySeed(mac, phone, 4);
    const sender = connect(phone);
    const signals: boolean[] = [];
    const receiver = connect(mac, async (work) => {
      const page = work();
      if (page.changed.length) signals.push(page.queueUnchanged === true);
      assert(!("reviewDecks" in page));
      return page;
    });
    const [[did]] = receiver.db.query("SELECT id FROM decks WHERE name LIKE ?", ["%" + active]);
    receiver.db.invoke("SetCurrentDeck", { did });
    const queue = () =>
      receiver.db.invoke<{ cards: { card: { id: string } }[] }>("GetQueuedCards", { fetchLimit: 1 })
        .cards[0].card.id;
    const first = queue();
    const cards = sender.db.query(
      "SELECT c.id FROM cards c JOIN notes n ON c.nid=n.id WHERE n.flds LIKE 'Planet %' ORDER BY c.due",
    );
    for (const [i, [id]] of cards.entries()) answer(sender.db, id, Date.now() - 100 + i);
    const step = async () => {
      await sender.step(false, AbortSignal.timeout(5000));
      const page = await receiver.step(false, AbortSignal.timeout(5000));
      assert.equal(page.conflicts, 0);
      assert(page.changed);
    };
    await step();
    assert(signals.length > 0);
    assert(
      signals.every((unchanged) => unchanged === (active === "Default")),
      JSON.stringify(signals),
    );
    assert.deepEqual(receiver.db.query("SELECT count(*) FROM revlog"), [[4]]);
    if (active === "Default") {
      assert.equal(queue(), first);
      // A mixed page must not lose the active grade after an earlier
      // unrelated undo. The first card is no longer available to grade.
      signals.length = 0;
      sender.db.invoke("Undo");
      answer(sender.db, first, Date.now());
      await step();
      assert(signals.includes(false));
      assert.notEqual(queue(), first);
    }
  });
}

test("an unchanged local receipt beside a remote grade keeps the active queue", async (t) => {
  const { mac, phone, connect, startRelay, config } = fixture(t);
  config.url = (await startRelay()).url;
  studySeed(mac, phone, 4);
  const sender = connect(phone);
  const signals: boolean[] = [];
  const receiver = connect(mac, async (work) => {
    const page = work();
    if (page.changed.length) signals.push(page.queueUnchanged === true);
    return page;
  });
  const [[remote]] = sender.db.query(
    "SELECT c.id FROM cards c JOIN notes n ON c.nid=n.id WHERE n.flds LIKE 'Planet %' LIMIT 1",
  );
  receiver.db.invoke("SetCurrentDeck", { did: "1" });
  const [[local]] = receiver.db.query("SELECT id FROM cards WHERE did=1 LIMIT 1");
  // The relay orders the unrelated grade first. The next packet confirms
  // the visible local answer without changing any of its scheduling rows.
  //
  //   receiver:  grade locally -------- upload ------> [peer, receipt]
  //   sender:               upload peer grade
  answer(receiver.db, local, Date.now() - 100);
  answer(sender.db, remote, Date.now());
  await sender.step(false, AbortSignal.timeout(5000));
  await receiver.step(false, AbortSignal.timeout(5000));
  assert.equal(receiver.status().cursor, 2);
  assert.equal(receiver.status().pending, 0);
  assert.equal(receiver.status().conflicts, 0);
  assert.deepEqual(receiver.db.query("SELECT count(*) FROM revlog"), [[2]]);
  assert.deepEqual(signals, [true]);
});
