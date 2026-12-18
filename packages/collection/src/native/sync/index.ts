import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { setTimeout as delay } from "node:timers/promises";
import { syncContext } from "./context.ts";
import { collectionSync } from "./collection.ts";
import { syncAccount } from "./account.ts";
import { quitSync } from "./quit.ts";
import { auth } from "./profile.ts";

export function createSyncController(
  core: CoreCollection,
  profile: string,
  notify: (event: string) => void,
) {
  const ctx = syncContext(core, profile, notify);
  const { activity, store, prompts, jobs, state, startTicks } = ctx;
  const transfers = collectionSync(ctx);
  const account = syncAccount(ctx, transfers.start);
  function startMedia() {
    if (
      state.closing ||
      state.quitting ||
      transfers.awaitingChoice ||
      jobs.active ||
      activity.pollMedia()
    )
      return;
    const p = store.read();
    if (!p.hkey || !p.mediaEnabled) return;
    startTicks();
    void jobs
      .run("media", () => core.invokeAsync("SyncMedia", auth(p)))
      .catch(transfers.failed)
      .finally(() => {
        activity.pollMedia();
      });
  }
  async function shutdown() {
    state.closing = true;
    transfers.clearChoice();
    prompts.clear();
    if (jobs.active) {
      jobs.stop();
      startTicks();
      await jobs.active.done.catch(() => {});
    }
    while (activity.pollMedia()) {
      core.invoke("AbortMediaSync");
      await delay(40);
    }
    ctx.stopTicks();
  }

  return {
    start: transfers.start,
    prepareQuit: quitSync(ctx, transfers),
    startMedia,
    shutdown,
    get busy() {
      return !!jobs.active;
    },
    mediaInterval() {
      // Periodic media has its own preference. Checking the interval needs
      // no SQL counts, even for a collection with millions of cards.
      const p = store.read();
      return p.hkey && p.mediaEnabled ? p.periodicMinutes : 0;
    },
    startAutomatic() {
      const p = store.read();
      if (
        !state.closing &&
        !state.quitting &&
        p.automatic &&
        p.hkey &&
        !jobs.active &&
        !activity.pollMedia()
      )
        transfers.start();
    },
    routes: {
      ...account,
      syncOverview: ctx.refreshOverview,
      syncActivity: () => activity.state,
      stopMediaSync: ({ ticket }: Commands["stopMediaSync"]["input"]) => activity.stopMedia(ticket),
      workspacePrompt: () => prompts.current,
      answerWorkspacePrompt: prompts.answer,
    },
  };
}
