import assert from "node:assert/strict";
import test from "node:test";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";
import { fixture } from "./fixture.ts";

function edit(db: CoreCollection, nid: number, changes: Partial<Record<0 | 1, string>>) {
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  Object.assign(note.fields, changes);
  db.invoke("UpdateNotes", { notes: [note] });
}

// Executable version of the worked example in sync/merge.rs. Each packet
// includes both fields, even though the writer changed only one. A naive
// full-row replacement would silently lose whichever edit arrived first.
for (const first of ["front", "back"]) {
  test(`offline front and back edits both survive when the ${first} arrives first`, async (t) => {
    const { mac, phone, config, connect, startRelay } = fixture(t);
    config.url = (await startRelay()).url;
    const desktop = connect(mac);
    const mobile = connect(phone);
    const nid = Number(desktop.db.query("SELECT min(id) FROM notes")[0][0]);
    const signal = () => AbortSignal.timeout(5000);
    edit(desktop.db, nid, { 0: "Star?", 1: "Sun" });
    for (const peer of [desktop, mobile]) await peer.step(false, signal());

    edit(desktop.db, nid, { 0: "Closest star?" });
    edit(mobile.db, nid, { 1: "The Sun" });
    const [a, b] = first === "front" ? [desktop, mobile] : [mobile, desktop];
    await a.step(false, signal());
    const receipt = await b.exchange(signal());
    assert.deepEqual(
      receipt.changes.map((change) => change.verdict),
      ["accepted", "accepted"],
    );

    // Drop the receipt. Retrying the second edit must restore the same
    // history, including the first edit that this writer hadn't yet seen.
    for (const peer of [b, a]) {
      await peer.step(false, signal());
      assert.deepEqual(peer.status(), { cursor: 3, conflicts: 0, pending: 0 });
      assert.deepEqual(peer.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields, [
        "Closest star?",
        "The Sun",
      ]);
    }
    const index = "SELECT sfld,csum FROM notes WHERE id=?";
    assert.deepEqual(desktop.db.query(index, [nid]), mobile.db.query(index, [nid]));
  });
}
