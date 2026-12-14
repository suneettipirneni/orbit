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
      let host: ReturnType<typeof webStudy>;
      host = webStudy(
        async (command, input) => {
          const result = await engine.call(command, input);
          if (armed && command === "previewFace") {
            armed = false;
            await peer.step(false, AbortSignal.timeout(5000));
            const step = await engine.call("orbitSyncStep", { wait: false });
            if (step?.changed) {
              applied = true;
              host.changed();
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
    },
  );
}
