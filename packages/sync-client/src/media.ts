// Media is delivered in chunks and unrelated files can finish between
// renders. A card face needs a new revision only when one of the files it
// uses becomes available. Keep that revision in the subscription closure.
//
//   current face uses cat.jpg   revision 0
//   cat.jpg installed           revision 7  -> notify
//   dog.jpg installed           revision 7  -> keep the pending update
//
// Filtering only the latest page during render could miss cat.jpg if
// React batched both notifications. A new face gets its own view.

import type { Store, SyncState } from "./types.ts";

// Match a card's local references once, outside the sync loop. Ignore plain
// text that happens to mention the same filename as an incoming attachment.
export function mediaKeys(html: string) {
  const keys = new Set<string>();
  const refs =
    /\[sound:([^\]]+)\]|<(?:img|audio|video|source|object)\b[^>]*?\s(?:src|data)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi;
  for (const [, sound, double, single, bare] of html.matchAll(refs)) {
    const name = (sound ?? double ?? single ?? bare).replaceAll("&amp;", "&");
    if (!name || /[/:\\]/.test(name)) continue;
    keys.add("media:" + name);
    try {
      keys.add("media:" + decodeURIComponent(name));
    } catch {
      // A literal percent sign is legal in a filename.
    }
  }
  return keys;
}

// Keep a per-face snapshot, including when unrelated pages commit before
// React renders. Subscribers observe only completed files for this face.
export function mediaView(media: Store<SyncState>, html: string): Store<number> {
  const keys = mediaKeys(html);
  let revision = 0;
  let seen = media.getSnapshot();
  const listeners = new Set<() => void>();
  let unsubscribe: (() => void) | undefined;
  function read() {
    const next = media.getSnapshot();
    if (next !== seen) {
      seen = next;
      if (next.keys?.some((key) => keys.has(key))) revision = next.revision ?? revision;
    }
    return revision;
  }
  return {
    getSnapshot: read,
    subscribe(listener) {
      if (!keys.size) return () => {};
      listeners.add(listener);
      unsubscribe ??= media.subscribe(() => {
        const previous = revision;
        if (read() !== previous) listeners.forEach((notify) => notify());
      });
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          unsubscribe?.();
          unsubscribe = undefined;
        }
      };
    },
  };
}

// File counts include chunks, complete jobs and partial transfers. A
// single recording might account for ten pending packets. Avoid calling
// that ten lost recordings. A media pause leaves grade sync running.
export function describeMediaRecovery({
  historyMismatch,
  updateRequired,
}: Pick<SyncState, "historyMismatch" | "updateRequired">) {
  if (historyMismatch)
    return "Attachment sync paused. Ask the server owner to restore the matching attachment history before retrying.";
  if (updateRequired)
    return (
      "Update " +
      (updateRequired === "app" ? "Orbit" : "the Orbit Sync server") +
      " to resume attachment sync."
    );
  return "";
}

// A local progress snapshot can arrive before the first network response.
// Use a primitive selector so partial chunks don't re-render library rows.
export function describeInitialMedia({
  seedRemaining,
  offline,
  accessDenied,
  historyMismatch,
  updateRequired,
}: Pick<
  SyncState,
  "seedRemaining" | "offline" | "accessDenied" | "historyMismatch" | "updateRequired"
>) {
  if (!seedRemaining || accessDenied || historyMismatch || updateRequired) return "";
  const label = seedRemaining === 1 ? "One attachment" : seedRemaining + " attachments";
  return (offline ? "Download paused · " : "") + label + " left to download";
}
