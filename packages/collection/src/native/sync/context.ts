import type { CoreCollection } from "@orbit/anki-core";
import type { SyncOverview } from "@orbit/contracts";
import { collectionCounts } from "./counts.ts";
import { syncActivity } from "./activity.ts";
import { syncJobs } from "./jobs.ts";
import { syncPrompts } from "./prompts.ts";
import { syncProfile } from "./profile.ts";
import { transferProgress } from "./progress.ts";

type Phase = "sync" | "upload" | "download";
export function syncContext(
  core: CoreCollection,
  profile: string,
  notify: (event: string) => void,
) {
  const store = syncProfile(core.databasePath, profile);
  const activity = syncActivity(core, notify);
  const prompts = syncPrompts(notify);
  const jobs = syncJobs(core);

  const state = { closing: false, quitting: false };
  let progressTimer: NodeJS.Timeout | undefined;
  let showProgressAt = 0;
  let lastCounts = collectionCounts(core);
  function refreshOverview(): SyncOverview {
    // Anki may hold the database lock during a transfer. Serve the last
    // counts until it finishes, but pick up sign-in and disconnect now.
    if (!jobs.active) lastCounts = collectionCounts(core);
    const { ankiLastSync, ...counts } = lastCounts;
    const settings = store.publicSettings(store.read());
    return {
      ...settings,
      ...counts,
      lastSync: ankiLastSync,
      mode: settings.signedIn ? "anki" : "local",
    };
  }

  function startTicks() {
    if (progressTimer) return;
    progressTimer = setInterval(tick, 150);
    progressTimer.unref();
  }
  function tick() {
    const job = jobs.active;
    if (job?.stopping) jobs.stop();
    const media = activity.pollMedia();
    if (!job && !media) {
      clearInterval(progressTimer);
      progressTimer = undefined;
      return;
    }
    if (
      state.closing ||
      !job ||
      !["sync", "upload", "download"].includes(job.kind) ||
      Date.now() < showProgressAt
    )
      return;
    const phase = job.kind as Phase;
    const progress = transferProgress(core, phase, job.stopping);
    if (prompts.current?.transfer) {
      prompts.update(progress);
      return;
    }
    const title = {
      sync: "Syncing collection",
      upload: "Uploading collection",
      download: "Downloading collection",
    }[phase];
    prompts.show(
      {
        title,
        message: profile + " · " + store.publicSettings(store.read()).server,
        action: null,
        transfer: progress,
      },
      (a) => {
        if (a.accepted) jobs.stop();
      },
    );
  }
  function requireIdle() {
    if (state.closing || state.quitting || jobs.active || activity.pollMedia())
      throw Error("Wait for the current sync to finish.");
  }

  function started() {
    activity.state.collectionActive = true;
    activity.record("Collection", "Synchronization started");
    showProgressAt = Date.now() + 450;
    startTicks();
  }
  function ended() {
    activity.state.collectionActive = false;
    if (prompts.current?.transfer) prompts.clear();
    activity.record("Collection", "Synchronization ended");
    activity.pollMedia();
    if (!state.closing) notify("refresh");
  }

  return {
    core,
    profile,
    notify,
    store,
    activity,
    prompts,
    jobs,
    state,
    refreshOverview,
    startTicks,
    requireIdle,
    started,
    ended,
    stopTicks() {
      clearInterval(progressTimer);
      progressTimer = undefined;
    },
  };
}
export type SyncContext = ReturnType<typeof syncContext>;
