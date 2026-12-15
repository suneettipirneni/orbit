import assert from "node:assert/strict";
import test from "node:test";
import { createSyncClient } from "@orbit/sync-client";
import { inspectStudyConflicts, reviewMediaNames, mediaKeys } from "../src/index.ts";
test("a scoped inspector refuses results from a host that ignores the card ID", async (t) => {
  const client = createSyncClient({
    conflicts: {
      async resolve() {
        throw Error("Unexpected resolution");
      },
      async inspect() {
        return {
          entries: [{ id: "a", version: "v", cursor: 1, kind: "review", subject: "42" }],
          total: 1,
          next: null,
        };
      },
    },
  });
  t.after(() => client.dispose());
  await assert.rejects(inspectStudyConflicts(client.conflicts, null, "7"), /isolate/);
  await assert.rejects(inspectStudyConflicts(client.conflicts, null, ""), /Invalid review card/);
  assert.equal((await inspectStudyConflicts(client.conflicts, null, "42")).total, 1);
});
test("availability asks once per local file and keeps extracted audio filenames literal", async () => {
  const html = [
    '<img src="sky%20%26%20moon.png#night"><img src="sky &amp; moon.png">',
    '[sound:100%20real.wav]<audio src="song.mp3?rev=1"></audio>',
    '<img src="https://example.com/picture"><img src="data:image/png;base64,AAA">',
    '<img src="..%2Fprivate"><img src="%00"><img src="..">',
  ].join("");
  assert.deepEqual(reviewMediaNames(html, ["clip.ogg", "song.mp3", "../private"]), [
    "sky & moon.png",
    "100%20real.wav",
    "song.mp3",
    "clip.ogg",
  ]);
  assert.deepEqual(reviewMediaNames("The word moon.png alone is plain text."), []);
});

test("HTML and sound tags keep both escaped and decoded names", () => {
  assert.deepEqual(
    [...mediaKeys('<img src="Mercury%20&amp;%20Venus.png">[sound:sun.mp3] other.png')],
    ["media:Mercury%20&%20Venus.png", "media:Mercury & Venus.png", "media:sun.mp3"],
  );
});
