import type { CoreCollection } from "@orbit/anki-core";
import type { SyncActivity } from "@orbit/contracts";
import { randomUUID } from "node:crypto";

export function idleActivity(): SyncActivity {
  return {
    collectionActive: false,
    mediaActive: false,
    mediaTicket: null,
    mediaStopping: false,
    mediaLog: [],
    events: [],
  };
}

export function syncActivity(core: CoreCollection, notify: (event: string) => void) {
  const state = idleActivity();
  let sequence = 0;
  function record(source: "Collection" | "Media", message: string) {
    state.events.unshift({ at: Date.now(), source, message });
    state.events.length = Math.min(30, state.events.length);
    notify("syncActivity");
  }
  function log(message: string) {
    if (
      !message ||
      (state.mediaLog[0]?.message === message && state.mediaLog[0].run === state.mediaTicket)
    )
      return;
    state.mediaLog.unshift({ id: ++sequence, run: state.mediaTicket, at: Date.now(), message });
    state.mediaLog.length = Math.min(50, state.mediaLog.length);
    notify("syncActivity");
  }
  function pollMedia() {
    let result: { active: boolean; progress?: { checked: string; added: string; removed: string } };
    try {
      result = core.invoke("MediaSyncStatus");
    } catch (error) {
      const message =
        (error as NodeJS.ErrnoException).code === "ANKI_INTERRUPTED"
          ? "Media sync stopped"
          : "Media sync failed";
      log(message);
      record("Media", message);
      result = { active: false };
    }
    if (result.active && !state.mediaActive) {
      state.mediaTicket = randomUUID();
      state.mediaActive = true;
      record("Media", "Checking attachments");
    }
    if (result.progress)
      log(
        [result.progress.checked, result.progress.added, result.progress.removed]
          .filter(Boolean)
          .join(" · "),
      );
    if (!result.active && state.mediaActive) {
      state.mediaActive = false;
      state.mediaStopping = false;
      state.mediaTicket = null;
      record("Media", "Media synchronization ended");
    }
    return state.mediaActive;
  }
  function stopMedia(ticket: string) {
    if (!pollMedia() || state.mediaTicket !== ticket) throw Error("This media sync has ended.");
    core.invoke("AbortMediaSync");
    state.mediaStopping = true;
    notify("syncActivity");
  }
  return { state, pollMedia, stopMedia, record };
}
