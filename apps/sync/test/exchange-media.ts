import assert from "node:assert/strict";
import type { fixture } from "./fixture.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { mediaJobs } from "../../../packages/collection/src/native/orbit-media-jobs.ts";
import { checkReplicas } from "./deck-fixture.ts";

// Publish notes first, then files in reverse device order. The outcome
// must not depend on the relay processing both streams in lockstep.
export async function exchange(group: ReturnType<typeof fixture>) {
  const folders = [group.mac, group.phone];
  group.config.url = (await group.startRelay()).url;
  const peers = folders.map((folder) => group.connect(folder));
  await checkReplicas(peers, 0);
  const journals = peers.map(({ db }, i) => {
    const journal = openOrbitMedia(
      db.mediaDirectory,
      group.configFor(folders[i]),
      mediaJobs(db, async (work) => work()),
    );
    group.cleanup.push(() => journal.close());
    return journal;
  });
  for (const journal of [journals[1], journals[0], journals[1]]) {
    for (let i = 0; ; i++) {
      assert(i < 12, "media did not converge");
      const page = await journal.step(false);
      assert.equal(page.conflicts, 0);
      if (!page.more && !page.pending) break;
    }
  }
  return peers;
}
