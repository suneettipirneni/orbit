import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { startWorkspaceEngine } from "../../../../packages/collection/src/native/engine.ts";
import { createSyncClient } from "../../../../packages/sync-client/src/index.ts";
import type { reviewNetwork } from "../review-network.ts";
import type { Draft } from "./drafts.ts";

export type Condition = "local" | "healthy" | "offline" | "stalled" | "lost-reply" | "storm";
type Network = Awaited<ReturnType<typeof reviewNetwork>>;

//   time this  |-- shared mutation -> owner IPC -> local commit -> reply --|
//   background                    |-- upload -> relay -> ordered echo ...
//
// Only the transport crosses the fault proxy. Blocking the IPC channel
// would prevent a local editor from reaching its own collection at all.
export async function session(
  databasePath: string,
  mode: Condition,
  edits: Draft[],
  network?: Network,
) {
  const owner = startWorkspaceEngine({ databasePath, profile: "Note benchmark" });
  const client = createSyncClient();
  let attempts = 0,
    errors = 0,
    successes = 0;
  const times: number[] = [];
  let finished = false;
  try {
    await owner.ready;
    if (mode !== "local")
      client.connect({
        local: () => owner.call("orbitLocalStatus", {}),
        async step(wait) {
          attempts++;
          try {
            const page = await owner.call("orbitSyncStep", { wait });
            successes++;
            return page;
          } catch (error) {
            errors++;
            throw error;
          }
        },
      });
    for (const [i, edit] of edits.entries()) {
      if (mode === "storm" && i % 50 === 0) {
        network!.setOnline(i % 100 !== 0);
        client.syncNow();
      }
      const start = performance.now();
      await client.mutate((input: Draft) => owner.call("saveNote", input), edit, {
        id: edit.commandId,
        lane: "editor",
        affects: ["collection"],
      });
      times.push(performance.now() - start);
      // Use the same idle interval in every condition. This also gives
      // a two-second exchange time to lose its first reply and retry
      // before the editor closes. The pause is outside the save timer.
      await sleep(10);
    }
    if (mode === "local") assert.equal(attempts, 0);
    else assert(attempts > 0);
    if (mode === "healthy") assert.equal(errors, 0);
    if (mode === "offline") assert.equal(successes, 0);
    if (mode === "offline" || mode === "storm") assert(errors > 0, "No failed exchange");
    if (mode === "healthy" || mode === "storm") assert(successes > 0, "No completed exchange");
    if (mode === "stalled") assert.equal(errors + successes, 0);
    const status = await owner.call("orbitLocalStatus", {});
    if (mode === "offline" || mode === "stalled") assert(status && status.pending >= edits.length);
    finished = true;
    return { times, attempts, successes, errors, pending: status?.pending };
  } finally {
    client.dispose();
    owner.close();
    const code = await owner.closed;
    // Preserve the original failure if startup or a save failed.
    if (finished) assert.equal(code, 0);
  }
}
