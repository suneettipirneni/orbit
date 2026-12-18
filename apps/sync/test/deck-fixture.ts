import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { devices } from "./three-devices.ts";

export const signal = () => AbortSignal.timeout(5000);
type Peer = Awaited<ReturnType<typeof devices>>["a"];
export const step = (peer: Peer) => peer.step(false, signal());

export async function deckFixture(t: TestContext) {
  const group = await devices(t);
  const { a, b, c } = group;
  const { id } = libraryCommands(a.db, "Study").createDeck({ name: "Offline destinations" });
  for (const peer of [a, b, c]) await step(peer);
  const remove = (peer: Peer) => peer.db.invoke("RemoveDecks", { dids: [id] });
  const move = (peer: Peer, card: number) =>
    peer.db.invoke("SetDeck", { cardIds: [card], deckId: id });
  const add = (peer: Peer, answer = "New offline answer") => {
    const { ntid } = peer.db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    const note = peer.db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["New offline question", answer];
    peer.db.invoke("AddNote", { note, deckId: id });
  };
  return { ...group, id, remove, move, add };
}

export async function checkReplicas(peers: Peer[], conflicts: number) {
  // Each writer can extend the log for an earlier peer. Publish first,
  // then drain every copy through all fragments and ordered decisions.
  for (const peer of peers) {
    for (let i = 0; i < 16 && peer.status().pending; i++) await step(peer);
  }
  for (const peer of peers) {
    let page = await step(peer);
    for (let i = 0; i < 16 && page.more; i++) page = await step(peer);
    assert.equal(page.more, false);
    assert.equal(peer.status().cursor, peers[0].status().cursor);
  }
  for (const peer of peers) {
    assert.deepEqual(
      peer.db.query(
        "SELECT id FROM cards WHERE did NOT IN (SELECT id FROM decks) OR (odid!=0 AND odid NOT IN (SELECT id FROM decks))",
      ),
      [],
    );
    assert.deepEqual(
      peer.db.query("SELECT id FROM cards WHERE nid NOT IN (SELECT id FROM notes)"),
      [],
    );
    assert.equal(peer.status().conflicts, conflicts);
    assert.equal(peer.status().pending, 0);
    for (const table of ["notes", "cards", "decks", "graves", "revlog", "orbit_versions"]) {
      const sql = "SELECT * FROM " + table + " ORDER BY 1";
      assert.deepEqual(peer.db.query(sql), peers[0].db.query(sql), table);
    }
  }
}
