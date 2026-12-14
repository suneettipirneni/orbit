// Match a card's local references once, outside the sync loop. Ignore plain
// text that happens to mention the same filename as an incoming attachment.
export function mediaKeys(html) {
  const keys = new Set();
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
export function mediaView(media, html) {
  const keys = mediaKeys(html);
  let revision = 0;
  let seen = media.getSnapshot();
  const listeners = new Set();
  let unsubscribe;
  function read() {
    const next = media.getSnapshot();
    if (next !== seen) {
      seen = next;
      if (next.keys?.some((key) => keys.has(key))) revision = next.revision;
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
          unsubscribe();
          unsubscribe = undefined;
        }
      };
    },
  };
}

// A local progress snapshot can arrive before the first network response.
// Use a primitive selector so partial chunks don't re-render library rows.
export function describeInitialMedia({ seedRemaining, offline, accessDenied }) {
  if (!seedRemaining || accessDenied) return "";
  const label = seedRemaining === 1 ? "One attachment" : seedRemaining + " attachments";
  return (offline ? "Download paused · " : "") + label + " left to download";
}
