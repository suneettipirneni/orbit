import type { CoreCollection } from "@orbit/anki-core";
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
  function counts() {
    const [[lastSync, cards, notes, decks]] = core.query(
      "SELECT ls,(SELECT COUNT(*) FROM cards),(SELECT COUNT(*) FROM notes),(SELECT COUNT(*) FROM decks) FROM col",
    );
    return {
      lastSync: Number(lastSync),
      cards: Number(cards),
      notes: Number(notes),
      decks: Number(decks),
    };
  }
  let lastCounts = counts();
  function refreshOverview() {
    if (!jobs.active) lastCounts = counts();
    return { ...store.publicSettings(store.read()), ...lastCounts };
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
