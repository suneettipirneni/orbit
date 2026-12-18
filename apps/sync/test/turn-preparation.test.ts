import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { webStudy } from "../../api/src/study/web.ts";
import { fixture } from "./fixture.ts";

for (const related of [false, true]) {
  test(
    "prepare a grade while syncing an edit to " + (related ? "the next card" : "another card"),
    async (t) => {
      const { mac, phone, config, connect, startRelay, cleanup } = fixture(t);
      config.url = (await startRelay()).url;
      writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
      const peer = connect(phone);
      const engine = startWorkspaceEngine({
        databasePath: join(mac, "collection.anki2"),
        profile: "Review",
      });
      cleanup.push(async () => {
        engine.close();
        await engine.closed;
      });

      // Force the edit to land between rendering and presenting the next
      // question. No timers, polling or assumptions about transport speed.
      let armed = false;
      let applied = false;
      let reads = 0;
      let reviewChanged: boolean | undefined;
      let host: ReturnType<typeof webStudy>;
      host = webStudy(
        async (command, input) => {
          if (command === "schedulerQueue") reads++;
          const result = await engine.call(command, input);
          if (armed && command === "previewFace") {
            armed = false;
            await peer.step(false, AbortSignal.timeout(5000));
            const step = await engine.call("orbitSyncStep", { wait: false });
            if (step?.changed) {
              applied = true;
              reviewChanged = step.reviewChanged;
              if (step.reviewChanged !== false) host.changed();
            }
          }
          return result;
        },
        async () => "frame",
      );

      const first = await host.call("startWebStudy", { deckId: 1 });
      assert(first.next);
      const [[second], [third]] = peer.db.query(
        "SELECT nid FROM cards ORDER BY due LIMIT 2 OFFSET 1",
      );
      const note = peer.db.invoke<{ fields: string[] }>("GetNote", {
        nid: related ? second : third,
      });
      note.fields[0] = "Updated on phone";
      peer.db.invoke("UpdateNotes", { notes: [note] });

      armed = true;
      const { id } = first;
      const receipt = await host.call("gradeStudyCard", {
        id,
        turn: first.next.card.turn,
        rating: 4,
      });
      assert(applied);
      assert(receipt);
      assert.equal(reviewChanged, related);
      // Initial question, next question, and only when needed a recheck.
      assert.equal(reads, related ? 3 : 2);
      const queued = await host.call("studyQueue", { id });
      assert(queued);
      if (related) {
        assert.equal(receipt.next, undefined);
        const fresh = await host.call("previewFace", {
          cardId: queued.cardId,
          side: "question",
          typedAnswer: "",
          includeAnswer: true,
        });
        assert.match(fresh.face.html, /Updated on phone/);
      } else {
        assert(receipt.next);
        assert.match(receipt.next.face.card.face.html, /Largest planet/);
        assert.equal(queued.presentation, receipt.next.card.presentation);
        assert.equal(queued.preserved, true);
      }
      assert.equal((await engine.call("library", {})).reviewed, 1);
      await peer.step(false, AbortSignal.timeout(5000));
      assert.equal(Number(peer.db.query("SELECT count(*) FROM revlog")[0][0]), 1);

      // The first edit either invalidates the open question or expires
      // the preceding grade's undo. Later batches touch only a third note.
      // Neither condition may get lost at the end of the same sync page.
      const [[firstNote]] = peer.db.query("SELECT nid FROM cards WHERE id=?", [
        first.next.card.cardId,
      ]);
      for (let i = 0; i < 20; i++) {
        const edit = peer.db.invoke<{ fields: string[] }>("GetNote", {
          nid: i ? third : related ? second : firstNote,
        });
        edit.fields[1] = "Edit " + i;
        peer.db.invoke("UpdateNotes", { notes: [edit] });
      }
      await peer.step(false, AbortSignal.timeout(5000));
      const page = await engine.call("orbitSyncStep", { wait: false });
      assert.equal(page?.cursor, peer.status().cursor);
      assert.equal(page?.reviewChanged, true);
      const after = await host.call("studyQueue", { id });
      assert(after);
      assert.equal(after.presentation, queued.presentation);
      assert.equal(after.change, related ? "updated" : undefined);
      if (related) {
        const accepted = await host.call("studyQueue", { id, resume: true });
        assert(accepted && accepted.presentation !== queued.presentation);
      }
    },
  );
}
