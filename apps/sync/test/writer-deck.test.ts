import assert from "node:assert/strict";
import test from "node:test";
import { branch } from "../../../packages/collection/src/native/decks/branches.ts";
import { customStudyCommands } from "../../../packages/collection/src/native/decks/custom-study.ts";
import { moveBranchCommands } from "../../../packages/collection/src/native/decks/move-branches.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";

test("moving a deck branch renames every descendant once and undo preserves deck IDs", async (t) => {
  const { db, peer, owner, audit } = await auditPair(fixture(t));
  const library = libraryCommands(db, "Study");
  const parentId = library.createDeck({ name: "Astronomy" }).id;
  const root = library.createDeck({ name: "Satellites" }).id;
  const child = library.createDeck({ name: "Satellites::Mars" }).id;
  await checkReplicas([owner, peer], 0);
  const move = moveBranchCommands(db);
  // A selection can include both an ancestor and a child. The child
  // should follow the ancestor and keep its place in the hierarchy.
  const { ticket } = move.previewMoveDeckBranches({ deckIds: [root, child], parentId });
  const save = () => move.moveDeckBranches({ ticket });
  await audit(save);
  assert.equal(branch(peer.db, child).path, "Astronomy::Satellites::Mars");
  assert.equal(branch(peer.db, root).path, "Astronomy::Satellites");
  save();
  assert.equal(owner.status().pending, 0);
  await audit(() => move.undoMoveDeckBranches({ ticket }));
  assert.equal(branch(peer.db, child).path, "Satellites::Mars");
  assert.equal(branch(peer.db, root).path, "Satellites");
});

for (const mode of ["newLimit", "reviewLimit", "cram"] as const) {
  test(`custom study ${mode} survives replay, retry and undo`, async (t) => {
    const { db, peer, owner, audit } = await auditPair(fixture(t));
    const study = customStudyCommands(db);
    const { ticket } = study.customStudyOptions({ deckId: 1 });
    const save = () =>
      study.applyCustomStudy(
        mode === "cram"
          ? { ticket, mode, amount: 2, kind: "new", include: [], exclude: [] }
          : { ticket, mode, amount: 5 },
      );
    await audit(save);
    const { deckId, canUndo } = save();
    assert.equal(owner.status().pending, 0);
    // A filtered session temporarily moves cards out of their home
    // deck. A limit extension leaves them in place. Check both IDs so
    // a peer can also return the cards when the session ends.
    const moved = () => peer.db.query("SELECT id FROM cards WHERE did=? AND odid=1", [deckId]);
    assert.equal(moved().length, mode === "cram" ? 2 : 0);
    assert(canUndo);
    await audit(() => study.undoCustomStudy({ ticket }));
    assert.equal(moved().length, 0);
  });
}
