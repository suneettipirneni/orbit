import { setTimeout as delay } from "node:timers/promises";
import type { collectionSync } from "./collection.ts";
import type { SyncContext } from "./context.ts";
import { mediaTransferProgress } from "./progress.ts";

export function quitSync(ctx: SyncContext, transfers: ReturnType<typeof collectionSync>) {
  const { activity, core, jobs, prompts, state, store } = ctx;
  let pending: Promise<void> | undefined;
  async function waitForMedia() {
    const revealAt = Date.now() + 450;
    while (!state.closing && activity.pollMedia()) {
      if (Date.now() >= revealAt) {
        const ticket = activity.state.mediaTicket!;
        const transfer = mediaTransferProgress(core, activity.state.mediaStopping);
        if (prompts.current?.transfer?.phase === "media") prompts.update(transfer);
        else
          prompts.show(
            {
              title: "Syncing media before quitting",
              message: ctx.profile + " · " + store.publicSettings(store.read()).server,
              action: "Stop sync and quit",
              transfer,
            },
            (answer) => {
              if (answer.accepted && ticket === activity.state.mediaTicket && activity.pollMedia())
                activity.stopMedia(ticket);
            },
          );
      }
      await delay(100);
    }
  }
  async function prepare(allowAutomatic: boolean) {
    const running = jobs.active;
    const alreadySyncing = running && ["sync", "upload", "download"].includes(running.kind);
    // A previous full-sync choice requires a user decision next time the profile opens.
    const hadChoice = transfers.awaitingChoice;
    transfers.clearChoice();
    state.quitting = true;
    if (running?.kind === "signin") jobs.stop();
    if (running) await running.done.catch(() => {});
    if (state.closing) return;
    const preferences = allowAutomatic ? store.read() : undefined;
    if (
      !hadChoice &&
      !alreadySyncing &&
      preferences?.automatic &&
      preferences.hkey &&
      !activity.pollMedia()
    ) {
      transfers.startOnQuit();
      await jobs.active?.done.catch(() => {});
    }
    await waitForMedia();
    if (!state.closing) prompts.clear();
  }
  return ({ allowAutomatic = true } = {}) => (pending ??= prepare(allowAutomatic));
}
