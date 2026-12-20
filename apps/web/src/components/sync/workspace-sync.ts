// Two browser tabs can display the same collection. The shared owner
// already has the data. A tab only needs to tell another tab when to
// read again or start a transfer.
//
//   tab A edits -> local commit -> tab B wakes uploader and rereads
//   tab B syncs -> refresh      -> tab A rereads without waking again
//   tab B hears its own echo    -> tab A reads only the local counters
//
// Keeping those messages distinct prevents each received change from
// being announced as a brand new edit. A workspace-only change can
// refresh a deck list while leaving the question on screen untouched.

import { createProfileAdapter, createSyncClient } from "@orbit/sync-client";
import type { CommitNotice } from "@orbit/contracts";
import { request } from "../../lib/api";
import { mediaChannel } from "./media-channel";

// Browser tabs share the local database. The one that advances the cursor
// may not be the one showing a card. Send a wake-up only, never card data.
let tabs: BroadcastChannel | undefined;
let mediaTabs: BroadcastChannel | undefined;
// A page applied by this tab already reached the query index through
// publishPage. Only legacy listeners (e.g. an open review) need its DOM
// event. Feeding it back into the client starts a second Home read.
function refresh(reviewChanged = true, queriesUpdated = false) {
  const event = new CustomEvent("orbit:refresh", {
    detail: reviewChanged ? null : "workspace",
  });
  window.dispatchEvent(Object.assign(event, { queriesUpdated }));
}
function notifyLocalCommit(event: Event) {
  const { scope, upload } = (event as CustomEvent<CommitNotice>).detail;
  // A private edit, like clearing local history, uses the same read-only
  // notification as a peer update. Neither adds work for another uploader.
  if (upload) tabs?.postMessage(scope === "workspace" ? "workspaceCommit" : "commit");
  else tabs?.postMessage(scope === "workspace" ? "workspace" : "refresh");
}
function changed(keys?: readonly string[], reviewChanged = true) {
  if (window.orbitQuit) return;
  refresh(reviewChanged, keys !== undefined);
  tabs?.postMessage(reviewChanged ? "refresh" : "workspace");
}

// A window can return from sleep while the network still reports
// "online". Let each channel decide if it needs a catch-up request.
// Keep uploads running when hidden so switching away after a grade
// still gives the next device a chance to see it.
function observeConnection(online: () => void, visible: () => void) {
  const onVisibility = () => {
    if (!document.hidden) visible();
  };
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", online);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", online);
  };
}

// Only the primary workspace starts a session. Auxiliary windows share
// the collection owner and receive its invalidations through Electron.
export const client = createSyncClient({
  subscribeTables(changed) {
    function committed(event: Event) {
      const { tables } = (event as CustomEvent<CommitNotice>).detail;
      changed(tables?.length ? tables : ["collection"]);
    }
    // Electron IPC, cross-tab notices and lost-response recovery need
    // no row contents. Older senders only know the collection changed.
    function received(event: Event) {
      if (!("queriesUpdated" in event && event.queriesUpdated)) changed(["collection"]);
    }
    window.addEventListener("orbit:localCommit", committed);
    window.addEventListener("orbit:refresh", received);
    return () => {
      window.removeEventListener("orbit:localCommit", committed);
      window.removeEventListener("orbit:refresh", received);
    };
  },
  uploadStatus: (operationId) => request("orbitUploadStatus", { operationId }),
  conflicts: {
    inspect: (before, cardId) =>
      request("orbitConflictPage", {
        before,
        cardId: cardId === undefined ? undefined : Number(cardId),
      }),
    async resolve(decision) {
      const receipt = await request("orbitResolveConflict", decision);
      if (receipt.changed.length) changed();
      return receipt;
    },
  },
});
export const adapter = createProfileAdapter({
  media: {
    local: () => request("orbitMediaStatus", {}),
    changed: (keys) => mediaTabs?.postMessage(keys),
    step: (wait, signal) => request("orbitMediaStep", { wait }, signal),
    subscribe(_wake, online, visible, progress) {
      const channel = new BroadcastChannel(mediaChannel);
      mediaTabs = channel;
      channel.onmessage = ({ data }) => {
        if (Array.isArray(data) && data.every((key) => typeof key === "string"))
          progress({ keys: data });
      };
      const detach = observeConnection(online, visible);
      return () => {
        channel.close();
        mediaTabs = undefined;
        detach();
      };
    },
  },
  collection: {
    activeChangeKey: "reviewChanged",
    local: () => request("orbitLocalStatus", {}),
    async step(wait, signal) {
      const page = await request("orbitSyncStep", { wait }, signal);
      // An ordered echo retires a queued operation without changing
      // visible rows. Only announce new positions from the exchange,
      // never from a count read, or two tabs could notify each other.
      if (page && !page.changed && page.cursor > client.getSnapshot().cursor)
        tabs?.postMessage("progress");
      return page;
    },
    subscribe(wake, online, visible, progress) {
      if (!window.orbitQuit) {
        tabs = new BroadcastChannel("orbit:collection");
        window.addEventListener("orbit:localCommit", notifyLocalCommit);
        tabs.onmessage = ({ data }) => {
          // An edit can commit in a tab whose connection is suspended.
          // Wake another uploader without bouncing incoming receipts back.
          if (data === "commit" || data === "workspaceCommit") wake();
          else if (data === "progress") return progress();
          else if (data === "refresh" || data === "workspace")
            progress({ keys: [], activeChanged: data === "refresh" });
          else return;
          refresh(data !== "workspace" && data !== "workspaceCommit");
        };
      }
      window.addEventListener("orbit:syncActivity", wake);
      const detach = observeConnection(online, visible);
      return () => {
        window.removeEventListener("orbit:localCommit", notifyLocalCommit);
        tabs?.close();
        tabs = undefined;
        window.removeEventListener("orbit:syncActivity", wake);
        detach();
      };
    },
    changed,
  },
});
