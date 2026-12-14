import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { fixture } from "./fixture.ts";

test("one browser session owns a turn and a failed preload never repeats a grade", async (t) => {
  const { mac, cleanup } = fixture(t);
  const engine = startWorkspaceEngine({
    databasePath: join(mac, "collection.anki2"),
    profile: "Browser",
  });
  cleanup.push(async () => {
    engine.close();
    await engine.closed;
  });
  let failFace = false;
  const server = await listen((command, input) => {
    if (failFace && command === "previewFace") {
      failFace = false;
      return Promise.reject(Error("Interrupted face preparation"));
    }
    return engine.call(command, input);
  }, false);
  cleanup.push(() => server.close());
  const url = new URL(server.url);
  const api = async (command: string, input: object) =>
    fetch(url.origin + "/api", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + url.hash.slice(1),
      },
      body: JSON.stringify({ command, input }),
    });
  async function read(command: string, input: object) {
    const response = await api(command, input);
    assert.equal(response.status, 200, command);
    return response.json();
  }
  const start = () => read("startWebStudy", { deckId: 1 });
  assert.equal((await api("startWebStudy", { deckId: 0 })).status, 400);
  const first = await start();
  const second = await start();
  const { id } = second;
  assert.notEqual(id, first.id);
  const turn = second.next.card.turn;
  const grade = (session: string, ticket: string) =>
    api("gradeStudyCard", { id: session, turn: ticket, rating: 4 });
  assert.equal((await api("gradeStudyCard", { id, turn, rating: 5 })).status, 400);
  assert.equal(
    (
      await api("schedulerGrade", {
        turn,
        cardId: second.next.card.cardId,
        deckId: 1,
        rating: 4,
        elapsedMs: 10,
      })
    ).status,
    400,
  );
  assert.equal((await api("editReviewNote", { id })).status, 400);
  assert.equal((await grade(first.id, first.next.card.turn)).status, 400);
  assert.equal((await grade(id, first.next.card.turn)).status, 400);
  assert.equal((await engine.call("library", {})).reviewed, 0);

  // Simulate a double submit while the first request is still preparing
  // the next card. The successful receipt should only require a new read.
  failFace = true;
  const replies = await Promise.all([grade(id, turn), grade(id, turn)]);
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 400]);
  assert.deepEqual(await replies.find((r) => r.ok)?.json(), { id });
  assert.equal(failFace, false);
  const recover = (session: string, ticket: string, rating = 4) =>
    read("studyGradeResult", { id: session, turn: ticket, rating });
  assert.deepEqual(await recover(id, turn), { id });
  assert.equal(await recover(id, turn, 1), null);
  assert.equal(await recover(first.id, turn), null);
  assert.equal(await recover(id, first.next.card.turn), null);
  assert.equal((await api("schedulerGradeResult", { commandId: turn })).status, 400);
  const next = await read("studyQueue", { id });
  assert.notEqual(next.cardId, second.next.card.cardId);
  await read("endStudySession", { id });
  assert.deepEqual(await recover(id, turn), { id, next: null });
  const summary = await read("reviewSummary", { id });
  assert.deepEqual(summary.ratings, [0, 0, 0, 1]);
  await start();
  assert.equal(await recover(id, turn), null);
  assert.equal((await api("reviewSummaryAction", { id: summary.id, action: "undo" })).status, 400);
  assert.equal((await engine.call("library", {})).reviewed, 1);
});
