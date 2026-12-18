import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { outlookRevision } from "../../../packages/collection/src/native/outlook-revision.ts";
import { fixture, grade } from "./fixture.ts";

test("the library chart can only reuse data across proven unrelated changes", () => {
  const chart = outlookRevision("owner");
  const first = chart.read(1, 100);
  chart.observe(["decks:[1]"]);
  chart.observe(["notes:[2]", "tags", "library"]);
  assert.equal(chart.read(1, 100), first);
  chart.observe(["decks:[1]"]);
  const tomorrow = chart.read(2, 200);
  assert.notEqual(tomorrow, first);
  let prior = tomorrow;
  for (const keys of [["cards:[2]"], ["revlog:[3]"], ["collection"], ["config"], ["future"], []]) {
    chart.observe(["notes:[2]"]);
    chart.observe(keys);
    chart.observe(["decks:[1]"]);
    const next = chart.read(2, 200);
    assert.notEqual(next, prior);
    prior = next;
  }
  assert.notEqual(chart.read(2, 200), prior);
  assert.notEqual(outlookRevision("reopened").read(1, 100), first);
});

test("a peer rename preserves the chart, a grade followed by a rename refreshes it", async (t) => {
  const { mac, phone, config, startRelay, connect, cleanup } = fixture(t);
  config.url = (await startRelay()).url;
  const peer = connect(phone);
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const engine = startWorkspaceEngine({
    profile: "Mac",
    databasePath: join(mac, "collection.anki2"),
  });
  cleanup.push(async () => {
    engine.close();
    await engine.closed;
  });
  const library = () => engine.call("library", {});
  async function rename(name: string) {
    peer.db.invoke("RenameDeck", { deckId: 1, newName: name });
    await peer.step(false, AbortSignal.timeout(5000));
    const page = await engine.call("orbitSyncStep", { wait: false });
    assert(page?.changed);
    assert.equal(page.conflicts, 0);
    const view = await library();
    assert.equal(view.decks.find((d) => d.id === 1)?.name, name);
    return view;
  }
  const initial = await library();
  assert(initial.outlookRevision);
  const named = await rename("Astronomy");
  assert.equal(named.outlookRevision, initial.outlookRevision);
  // React can miss intermediate snapshots during a transition. The
  // chart must see the grade even if the last packet was only a rename.
  grade(peer.db, "easy");
  const updated = await rename("Planets");
  assert.equal(updated.reviewed, 1);
  assert.notEqual(updated.outlookRevision, named.outlookRevision);
  assert.equal((await rename("Science")).outlookRevision, updated.outlookRevision);
});
