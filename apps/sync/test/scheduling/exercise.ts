import assert from "node:assert/strict";
import { copyFileSync, readFileSync, cpSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { studyScheduler } from "../../../../packages/anki-renderer/src/node/study/index.ts";
import { snapshot as buildSnapshot } from "../../snapshot.ts";
import { joinReplica } from "../../join.ts";
import { publishOriginal } from "../snapshot-fixture.ts";
import { fixture } from "../fixture.ts";
import { compareWithAnki, snapshot, type Cycle } from "./comparison.ts";
import { prepareSeed, type Scenario } from "./seed.ts";

export async function exercise(t: TestContext, scenario: Scenario) {
  const group = fixture(t);
  const { mac, phone, config, connect, startRelay, relay, owner } = group;
  const { plain, paired, deckId } = prepareSeed(mac, scenario, config.key);
  for (const folder of [mac, phone]) copyFileSync(paired, join(folder, "collection.anki2"));
  config.url = (await startRelay()).url;
  const { root, objects, target } = await publishOriginal(group);
  const source = connect(mac);
  const peer = connect(phone);
  const { db } = source;

  // Scheduling scripts are a local choice. A peer must receive their
  // outcome without executing or even installing the author's script.
  if (scenario === "custom")
    db.invoke("SetConfigString", {
      key: "CARD_STATE_CUSTOMIZER",
      value:
        'states.easy.normal.review.scheduledDays = 17; customData.easy = {interval:17, source:"golden"};',
    });
  assert.equal(source.status().pending, 0);
  const study = studyScheduler(db);
  study.schedulerDeck({ deckId });
  const card = study.schedulerQueue({ deckId });
  assert(card);
  const entry = study.schedulerGrade({
    deckId,
    cardId: card.cardId,
    turn: card.turn,
    rating: scenario === "rollover" ? 1 : 4,
    elapsedMs: 1280,
  });
  assert(entry);
  const graded = snapshot(db);
  // Lose the first response. Only the relay knows the grade is final.
  // The third device must start with that exact schedule, then replay
  // the undo from the suffix without replaying the grade a second time.
  assert.equal((await source.exchange(AbortSignal.timeout(5000))).head, 1);
  const prefix = await buildSnapshot(root, objects);
  cpSync(objects, join(relay, "objects"), { recursive: true });
  await joinReplica(
    {
      version: 1,
      url: config.url,
      token: config.token,
      base: owner.seed!.manifest,
      manifest: prefix.manifest,
      secret: owner.seed!.secret,
    },
    target,
  );
  const third = connect(target);
  assert.equal(third.pending().cursor, 1);
  assert.deepEqual(snapshot(third.db), graded, scenario + " snapshot");
  study.schedulerUndo({ entry });
  const cycle: Cycle = [graded, snapshot(db)];
  compareWithAnki(scenario, plain, "node", cycle);

  // The relay decides both positions. Inspect the prefix after just the
  // answer as well as after undo. Comparing only the end could let a
  // receiver that ignored both operations pass.
  const page = await source.exchange(AbortSignal.timeout(5000));
  assert.equal(page.changes.length, 2);
  for (const [index, change] of page.changes.entries()) {
    assert.equal(change.verdict, "accepted");
    source.apply(change.cursor, change);
    peer.apply(change.cursor, change);
    assert.deepEqual(snapshot(peer.db), cycle[index], scenario + " replay " + change.cursor);
  }
  assert.deepEqual(source.status(), { pending: 0, cursor: 2, conflicts: 0 });
  assert.deepEqual(peer.status(), source.status());
  await third.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(third.status(), source.status());
  assert.deepEqual(snapshot(third.db), cycle[1], scenario + " snapshot undo");
  return {
    plain,
    cycle,
    sample: {
      scenario,
      deckId: String(deckId),
      key: config.key,
      database: readFileSync(paired).toString("base64"),
      changes: page.changes,
    },
  };
}
