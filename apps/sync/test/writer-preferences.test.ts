import assert from "node:assert/strict";
import test from "node:test";
import { cardDistributionCommands } from "../../../packages/collection/src/native/card-distributions.ts";
import { customSchedulingCommands } from "../../../packages/collection/src/native/custom-scheduling.ts";
import { studyPreferenceCommands } from "../../../packages/collection/src/native/study-preferences.ts";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { snapshot } from "./writers/snapshot.ts";

// A script can affect a future grade, but synchronizing its source would
// install executable code on another device. Only the resulting schedule
// and explicitly shared queue preferences belong in the replicated rows.
test("study preferences travel without graph settings or custom scheduling code", async (t) => {
  const group = fixture(t);
  const { db, peer, audit, owner } = await auditPair(group);
  type Graph = { futureDueShowBacklog: boolean; cardCountsSeparateInactive: boolean };
  const graph = (core: typeof db) => core.invoke<Graph>("GetGraphPreferences");
  const initial = graph(peer.db);
  const before = snapshot(db);
  const local = cardDistributionCommands(db);
  local.setForecastBacklog({ show: !initial.futureDueShowBacklog });
  local.setGraphInactivePreference({ separate: !initial.cardCountsSeparateInactive });
  const source = "// my private scheduling rules";
  const script = (core: typeof db) => customSchedulingCommands(core, "Study");
  script(db).saveCustomScheduling({ previous: "", source, profile: "Study" });
  assert.deepEqual(snapshot(db), before);
  assert.equal(owner.status().pending, 0);
  const study = studyPreferenceCommands(db, "Study");
  const previous = study.studyPreferences();
  const settings = { rollover: 7, learnAheadSecs: 960 };
  const keys = await audit(() =>
    study.saveStudyPreferences({ profile: "Study", previous, settings }),
  );
  assert.deepEqual(keys, ['config:["collapseTime"]', 'config:["rollover"]']);
  assert.deepEqual(studyPreferenceCommands(peer.db, "Study").studyPreferences(), settings);
  assert.deepEqual(graph(peer.db), initial);
  assert.equal(script(peer.db).customScheduling().source, "");
  db.close();
  const reopened = group.connect(group.mac).db;
  assert.equal(graph(reopened).futureDueShowBacklog, !initial.futureDueShowBacklog);
  assert.equal(graph(reopened).cardCountsSeparateInactive, !initial.cardCountsSeparateInactive);
  assert.equal(script(reopened).customScheduling().source, source);
});
