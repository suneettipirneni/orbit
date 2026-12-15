import assert from "node:assert/strict";
import test from "node:test";
import { browserActions } from "../../../packages/collection/src/native/browser/actions.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { fixture, grade } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";

test("bulk moves, undo, flags and queue changes preserve a reviewed card's history", async (t) => {
  const { db, peer, audit } = await auditPair(fixture(t));
  const browser = browserActions(db);
  const cardIds = db.query("SELECT id FROM cards ORDER BY id").map(([id]) => Number(id));
  await audit(() => grade(db, "easy"));
  const history = db.query("SELECT * FROM revlog");
  let deckId = 0;
  await audit(() => {
    deckId = libraryCommands(db, "Study").createDeck({ name: "New home" }).id;
  });
  let ticket: string | undefined;
  await audit(() => {
    ticket = browser.moveCards({ cardIds, deckId }).undoTicket;
  });
  await audit(() => {
    assert(ticket);
    browser.undoMoveCards({ ticket });
  });
  await audit(() => browser.changeCards({ action: "flag", flag: 3, cardIds }));

  // The first card is already suspended. Burying the group must leave
  // that card alone, including in the packet sent to the other device.
  const [first, ...rest] = cardIds;
  await audit(() => browser.changeCards({ action: "suspend", cardIds: [first] }));
  for (const action of ["bury", "unbury"] as const) {
    const keys = await audit(() => browser.changeCards({ action, cardIds }));
    assert.deepEqual(
      keys.filter((key) => key.startsWith("cards:")),
      rest.map((id) => "cards:[" + id + "]").sort(),
    );
  }
  await audit(() => browser.changeCards({ action: "unsuspend", cardIds }));
  assert.deepEqual(peer.db.query("SELECT * FROM revlog"), history);
});

test("bulk tag edits replicate the catalog and every affected note together", async (t) => {
  const { db, audit } = await auditPair(fixture(t));
  const browser = browserActions(db);
  const cardIds = db.query("SELECT id FROM cards ORDER BY id").map(([id]) => Number(id));
  await audit(() => browser.changeTags({ cardIds, mode: "add", tags: "space planet draft" }));
  await audit(() => browser.changeTags({ cardIds, mode: "remove", tags: "draft" }));
  for (const marked of [true, false]) {
    await audit(() => browser.setNotesMarked({ cardIds, marked }));
  }

  // Removing a tag from its last note can leave an unused catalog row.
  // Clearing that row later is a separate write, even with zero note edits.
  const change = (action: Parameters<typeof browser.changeTagCatalog>[0]["action"]) =>
    audit(() => browser.changeTagCatalog({ ticket: browser.tagCatalog().ticket, action }));
  await change({ kind: "rename", name: "planet", newName: "world" });
  await change({ kind: "move", names: ["world"], parent: "space" });
  await change({ kind: "remove", name: "space::world" });
  const keys = await change({ kind: "clear" });
  assert(keys.every((key) => key.startsWith("tags:")));
});
