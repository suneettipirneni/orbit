import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { browserActions } from "../../../packages/collection/src/native/browser/actions.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { studyPreferenceCommands } from "../../../packages/collection/src/native/study-preferences.ts";
import { importDeck } from "./import-fixture.ts";
import { bind } from "../accounts/registry.ts";
import { accounts } from "./account-fixture.ts";
import { swiftInvitations } from "./swift-invitations.ts";
import { grade } from "./fixture.ts";
import { skipStockAnki } from "./stock-anki.ts";
import { schedulingBridge } from "./scheduling/swift.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";

// Both runners receive the same private invite. Swift must fetch the
// encrypted database and media from the relay before Node checks the
// resulting changes on its independent collection.
export async function swiftExchange(
  t: TestContext,
  platform: "macOS" | "simulator",
  run: (seed: string, scheduling?: string) => Promise<void>,
) {
  const { mac, relay, config, owner, connect, cleanup, login, db, start, access } =
    await accounts(t);
  const user = await login("mobile");
  const collection = String(bind(db, relay, user.id, "Mobile"));
  await start();
  // Approve from the account service. Only the device grant and the
  // encrypted seed travel to iOS, even in the test harness.
  const approve = async (token: string) =>
    assert.equal((await access(user.cookie, collection, token)).status, 204);
  await approve(owner.token);
  await approve(config.token);
  writeFileSync(join(mac, "collection.media", "moon.png"), Buffer.alloc(1024 * 1024 + 42, 7));
  writeFileSync(join(mac, "collection.media", "earlier.bin"), Buffer.alloc(1024 * 1024, 9));
  const invitation = await publishSeed(mac, relay, { ...config, token: credential() });
  const hash = verifier(invitation.token);
  await manage(owner, { action: "invite", token: invitation.token });
  await approve(invitation.token);
  const directory = join(mac, "collection.media");
  const media = openOrbitMedia(directory, config);
  cleanup.push(() => media.close());
  // The seed already includes moon.png. Only the post-pairing file
  // should enter the incremental log.
  writeFileSync(join(directory, "arrival.png"), Buffer.alloc(480000, 19));
  for (let i = 0; i < 4; i++) await media.step(false);
  writeFileSync(join(directory, "prism.mp3"), Buffer.alloc(140000, 37));
  for (let i = 0; i < 2; i++) await media.step(false);
  assert.deepEqual(await media.status(), { cursor: 6, pending: 0, receiving: 0, conflicts: 0 });
  const peer = connect(mac);
  const nid = peer.db.query("SELECT min(id) FROM notes")[0][0];
  const note = peer.db.invoke<{ fields: string[]; tags: string[] }>("GetNote", { nid });
  note.fields[0] = "From the Mac";
  note.tags = ["astronomy"];
  note.fields[1] = "Answer.".repeat(40000);
  peer.db.invoke("UpdateNotes", { notes: [note] });
  grade(peer.db, "easy");
  const library = libraryCommands(peer.db, "Mac");
  const art = {
    tone: "midnight",
    scene: "waves",
    symbol: "physics",
    lettering: "serif",
  } as const;
  const { id } = library.createDeck({ name: "Science::Optics", art });
  browserActions(peer.db).changeSavedSearch({
    action: "save",
    name: "Experiments",
    query: "tag:physics",
    scope: "all",
  });
  const { ntid } = peer.db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const added = peer.db.invoke<{ fields: string[]; tags: string[] }>("NewNote", { ntid });
  added.fields = ["<b>Prism</b>[sound:prism.mp3]", "Dispersion"];
  added.tags = ["physics"];
  peer.db.invoke("AddNote", { note: added, deckId: id });
  const [[card, prism]] = peer.db.query("SELECT id,nid FROM cards WHERE did=?", [id]);
  const shelf = studySetStore(peer.db, "Mac", "paired");
  cleanup.push(() => shelf.close());
  const practice = shelf.routes.editStudySet({
    collectionId: "paired",
    action: "create",
    name: "Practice",
    ids: [Number(card)],
  })!;
  // One page of ordinary deltas larger than the original 64-entry
  // window. The iOS actor must commit every prefix before applying the
  // following fragmented import.
  for (let i = 0; i < 140; i++) peer.db.invoke("SetFlag", { cardIds: [card], flag: 1 + (i % 3) });
  // Exercise the same cooperative bulk path in the Swift actor while
  // keeping the existing review and deck edits on separate cards.
  importDeck(peer.db, mac, 1024, 2);
  const prefs = studyPreferenceCommands(peer.db, mac);
  const previous = prefs.studyPreferences();
  prefs.saveStudyPreferences({
    profile: mac,
    previous,
    // Both grades should fall on the same study day even if building
    // and booting the simulator takes us past the default 4 am cutoff.
    settings: { ...previous, learnAheadSecs: 570, rollover: (new Date().getHours() + 12) % 24 },
  });
  let sent = await peer.step(false, AbortSignal.timeout(5000));
  assert(sent.pending > 0);
  for (let i = 0; i < 20 && sent.pending; i++) {
    sent = await peer.step(false, AbortSignal.timeout(5000));
  }
  assert.equal(sent.pending, 0);
  assert.equal(library.library().reviewed, 1);

  // Leave this addition offline until the phone has edited and graded
  // the same card. Its later answer edit must preserve both memberships.
  peer.db.invoke("AddNoteTags", { noteIds: [prism], tags: "spectrum" });
  const recovery = { ...invitation, token: credential() };
  await manage(owner, { action: "invite", token: recovery.token });
  await approve(recovery.token);
  const invites = await swiftInvitations(t, invitation, recovery, () =>
    manage(owner, { action: "revoke", id: hash.slice(0, 16) }),
  );
  const scheduling = skipStockAnki ? undefined : await schedulingBridge(t, platform);
  await run(invites.endpoint, scheduling?.url);
  scheduling?.verify();
  await invites.verify();
  const sessions = await manage(owner, { action: "list" });
  assert(
    sessions.some(
      (s) => s.client === "ios" && s.status === "revoked" && s.invitation === hash.slice(0, 16),
    ),
  );
  let page = await peer.step(false, AbortSignal.timeout(5000));
  for (let i = 0; i < 8 && page.more; i++) {
    page = await peer.step(false, AbortSignal.timeout(5000));
  }
  assert.equal(page.more, false);
  assert(page.cursor > sent.cursor);
  assert.equal(page.conflicts, 0);
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog ORDER BY id"), [[4], [4]]);
  assert.deepEqual(
    peer.db.query(
      "SELECT c.reps,n.flds,n.tags FROM cards c JOIN notes n ON n.id=c.nid WHERE c.id=?",
      [card],
    ),
    [
      [
        1,
        "<b>Prism</b>[sound:prism.mp3]\x1fRefraction[sound:message.m4a]",
        " physics rainbow spectrum ",
      ],
    ],
  );
  const updated = shelf.routes.studySetCards({ collectionId: "paired", id: practice });
  assert.equal(updated.missing, 0);
  assert.equal(updated.ids.length, 2);
  assert(updated.ids.includes(Number(card)));
  assert.equal(
    shelf.routes.studySets().sets.some((s) => s.name === "Phone selections" && s.count === 1),
    true,
  );
  const synced = library.library();
  assert.equal(synced.reviewed, 2);
  assert(synced.decks.some((d) => d.name === "During catch-up"));
  assert.deepEqual(synced.deckCovers, [["Science::Local", art]]);
  const deck = synced.decks.find((d) => d.id === id);
  assert.equal(deck?.name, "Local");
  assert.equal(deck?.new, 1);
  assert.equal(deck?.total, 2);
  assert.equal(synced.decks.find((d) => d.id === 1)?.new, 2);
  const [mirror] = peer.db.query("SELECT flds FROM notes WHERE flds LIKE 'Mirror%'");
  assert(mirror[0] === "Mirror\x1f" + "Reflection".repeat(25000));
  await media.step(false);
  assert.equal(readFileSync(join(directory, "phone.txt"), "utf8"), "From iOS");
  for (let i = 0; i < 2 && (await media.status()).cursor < 9; i++) await media.step(false);
  assert.equal((await media.status()).cursor, 9);
  const saved = createHash("sha256").update("at save").digest("hex");
  assert.equal(readFileSync(join(mac, "orbit-media", saved), "utf8"), "at save");
  assert.equal(readFileSync(join(directory, "message.m4a"), "utf8"), "replacement");
}
