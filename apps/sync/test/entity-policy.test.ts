import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { setConfig } from "../../../packages/collection/src/native/config.ts";
import { fixture } from "./fixture.ts";

// Compare against the public v1 header independently of the engine. A
// sender and receiver upgraded together could otherwise agree on a new
// spelling and silently stop competing with a still-offline old phone.
test("entity policies retain historical version identities and assignment markers", (t) => {
  const group = fixture(t);
  const replica = group.connect(group.mac);
  const { db } = replica;
  const secret = createHmac("sha256", Buffer.from(group.config.key, "hex"))
    .update("Orbit/versions/v1")
    .digest();
  function expectClaims(rebase: boolean, ...inputs: string[]) {
    const { body } = replica.pending().packets.at(-1)!;
    const keys = inputs
      .map((input) => createHmac("sha256", secret).update(input).digest("hex").slice(0, 32))
      .sort();
    const prefix = Buffer.from("Orbit/writes/v1" + (rebase ? "\x01" : "\x00")).toString("hex");
    assert.equal(body.slice(0, 32), prefix);
    assert.equal(parseInt(body.slice(32, 40), 16), keys.length);
    // Each claim has a 32-character resource and a 24-character parent.
    assert.deepEqual(
      keys.map((_, i) => body.slice(40 + i * 56, 72 + i * 56)),
      keys,
    );
  }
  const id = "24952ac8-294b-4125-b7ed-aa4311f9a107";
  const key = JSON.stringify([id]);
  const edit = (edit: object) => db.invoke("OrbitSync", { action: "editStudySet", edit });
  edit({ op: "create", set: { id, name: "Exam", refs: [] } });
  expectClaims(false, "set-title/0/" + key, "set-visibility/0/" + key);
  edit({ op: "rename", id, name: "Final" });
  expectClaims(true, "set-title/0/" + key);
  edit({ op: "add", id, refs: ["A", "B"].map((note_guid) => ({ note_guid, card_ord: 0 })) });
  expectClaims(true, "set-members/0/" + JSON.stringify(id));
  edit({ op: "delete", id });
  expectClaims(true, "set-visibility/0/" + key);
  setConfig(db, "rollover", 9, true);
  expectClaims(true, 'scheduling/0/["rollover"]');
  setConfig(db, "flagLabels", { "1": "Exam" }, true);
  expectClaims(true, 'library/0/["flagLabels","1"]');
  setConfig(db, "savedFilters", { Exam: "deck:Exam" }, true);
  expectClaims(false, 'library/0/["savedFilters","Exam"]');
});
