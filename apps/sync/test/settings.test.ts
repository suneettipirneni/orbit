import assert from "node:assert/strict";
import test from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { limitCommands } from "../../../packages/collection/src/native/decks/limits.ts";
import { studyTiming } from "../../../packages/collection/src/native/library.ts";
import { studyPreferenceCommands } from "../../../packages/collection/src/native/study-preferences.ts";
import { fixture } from "./fixture.ts";

const signal = () => AbortSignal.timeout(5000);
function save(db: CoreCollection, patch: { rollover?: number; learnAheadSecs?: number }) {
  const prefs = studyPreferenceCommands(db, "test");
  const previous = prefs.studyPreferences();
  prefs.saveStudyPreferences({ profile: "test", previous, settings: { ...previous, ...patch } });
}

test("offline queue policy survives restart and converges per setting in server order", async (t) => {
  const { mac, phone, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const offline = connect(phone);
  const before = studyTiming(a.db);
  save(offline.db, { rollover: 7, learnAheadSecs: 960 });
  assert.equal(offline.status().pending, 2);
  offline.db.close();
  save(a.db, { learnAheadSecs: 600 });
  await a.step(false, signal());

  const b = connect(phone);
  const page = await b.exchange(signal());
  assert.deepEqual(page.changes.map((c) => c.verdict).sort(), ["accepted", "accepted", "rebased"]);
  for (const { body } of page.changes) {
    for (const key of ["rollover", "collapseTime"]) assert(!Buffer.from(body, "hex").includes(key));
  }
  // A lost response must reuse both operation IDs and the same verdicts.
  assert.deepEqual(await b.exchange(signal()), page);
  for (const peer of [a, b]) {
    await peer.step(false, signal());
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
    assert.deepEqual(studyPreferenceCommands(peer.db, "test").studyPreferences(), {
      rollover: 7,
      learnAheadSecs: 960,
    });
    assert.notEqual(studyTiming(peer.db).cutoff, before.cutoff);
  }
  assert.deepEqual(studyTiming(a.db), studyTiming(b.db));
});

test("default materialization and device preferences stay private while FSRS and daily policy sync", async (t) => {
  const { mac, phone, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const b = connect(phone);
  save(a.db, {});
  for (const key of ["orbitPinnedDecks", "defaultSearchText", "cardStateCustomizer", "RollOver"]) {
    setConfig(a.db, key, "local", true);
  }
  assert.equal(a.status().pending, 0);
  setConfig(a.db, "fsrs", true, true);
  const limits = limitCommands(a.db);
  const { ticket, policy, overrides } = limits.deckLimits({ deckId: 1 });
  limits.saveDeckLimits({
    ticket,
    overrides,
    policy: { ...policy, newCardsIgnoreReviewLimit: true },
  });
  assert.equal(a.status().pending, 2);
  await a.step(false, signal());
  await b.step(false, signal());
  assert.equal(b.db.invoke<{ fsrs: boolean }>("GetDeckConfigsForUpdate", { did: 1 }).fsrs, true);
  assert.equal(
    limitCommands(b.db).deckLimits({ deckId: 1 }).policy.newCardsIgnoreReviewLimit,
    true,
  );
  assert.deepEqual(b.db.query("SELECT key FROM config WHERE CAST(val AS TEXT) = '\"local\"'"), []);
});

test("a stale limit change rejects its accompanying preset update atomically", async (t) => {
  const { mac, phone, connect, config, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac);
  const b = connect(phone);
  const limits = limitCommands(b.db);
  const initial = limits.deckLimits({ deckId: 1 });
  const { ticket, policy, presetNew, presetReview, overrides } = initial;
  limits.saveDeckLimits({
    ticket,
    overrides,
    policy: { ...policy, applyAllParentLimits: true },
    preset: { new: presetNew + 1, review: presetReview },
  });
  assert.equal(b.status().pending, 1);
  setConfig(a.db, "applyAllParentLimits", true, true);
  setConfig(a.db, "applyAllParentLimits", false, true);
  await a.step(false, signal());
  const page = await b.exchange(signal());
  assert.equal(page.changes.at(-1)?.verdict, "conflict");
  for (const peer of [a, b]) {
    await peer.step(false, signal());
    assert.equal(peer.status().conflicts, 1);
    const result = limitCommands(peer.db).deckLimits({ deckId: 1 });
    assert.equal(result.presetNew, presetNew);
    assert.deepEqual(result.policy, policy);
  }
});

test("invalid queue values or a failed second enqueue roll the entire preference save back", (t) => {
  const { mac, connect } = fixture(t);
  const peer = connect(mac);
  const prefs = studyPreferenceCommands(peer.db, "test");
  const before = prefs.studyPreferences();
  for (const [key, invalid] of [
    ["rollover", 24],
    ["collapseTime", -1],
    ["fsrs", 1],
  ] as const) {
    assert.throws(() => setConfig(peer.db, key, invalid, true));
  }
  peer.db.query(
    "CREATE TEMP TRIGGER fail_settings BEFORE INSERT ON orbit_outbox WHEN (SELECT count(*) FROM orbit_outbox)>0 BEGIN SELECT RAISE(ABORT,'full disk'); END",
  );
  assert.throws(() => save(peer.db, { rollover: 9, learnAheadSecs: 300 }));
  assert.deepEqual(prefs.studyPreferences(), before);
  assert.equal(peer.status().pending, 0);
  assert.deepEqual(peer.db.query("SELECT * FROM orbit_proposals"), []);
  assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
});
