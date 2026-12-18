import assert from "node:assert/strict";
import test from "node:test";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture, grade } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";

for (const kind of ["review", "note"] as const) {
  for (const choice of ["keep", "restore"] as const) {
    test(`audit ${choice} after competing offline ${kind} changes`, async (t) => {
      const { owner, peer, audit } = await auditPair(fixture(t));
      if (kind === "review") {
        grade(owner.db, "easy", 900);
        grade(peer.db, "good", 1200);
      } else {
        for (const { db } of [owner, peer]) {
          const [[nid]] = db.query("SELECT min(id) FROM notes");
          const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
          note.fields[0] = db === owner.db ? "Mac" : "Phone";
          db.invoke("UpdateNotes", { notes: [note] });
        }
      }

      // Start the audit only once both devices have seen the same winner.
      // Even keeping it must publish one row, otherwise the phone will
      // keep asking about a conflict that the Mac has already dismissed.
      await checkReplicas([owner, peer], 1);
      const [entry] = owner.inspect(null).entries;
      assert.equal(entry.kind, kind);
      assert(entry.canRestore);
      const keys = await audit(() => owner.resolve({ ...entry, choice }));
      assert.equal(keys.filter((key) => key.startsWith("orbit_resolutions:")).length, 1);
      if (choice === "keep") assert.equal(keys.length, 1);
      if (kind === "review") {
        assert.deepEqual(peer.db.query("SELECT ease,time FROM revlog"), [
          choice === "keep" ? [4, 900] : [3, 1200],
        ]);
      } else {
        assert.equal(
          peer.db
            .query("SELECT flds FROM notes ORDER BY id LIMIT 1")[0][0]
            ?.toString()
            .split("\x1f")[0],
          choice === "keep" ? "Mac" : "Phone",
        );
      }
    });
  }
}
