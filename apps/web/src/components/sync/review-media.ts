// A review window can show a question while its picture is still on the
// way. The workspace hears about completed files first. It sends their
// local keys to the review window, which intersects that list with the
// files referenced by the visible face. Only matching filenames reach
// the card frame. This avoids reloading the question for every file in
// a large import and hides unrelated filenames from card scripts.

import type { AnkiCardHandle } from "@orbit/anki-renderer";
import { mediaKeys } from "@orbit/react-hooks";
import { useEffect, type RefObject } from "react";

// The study window shares the workspace origin and has no sync session
// of its own. Keep card content, paths and credentials off this channel.
const channelName = "orbit:review-media";

export function publishMedia(keys: readonly string[]) {
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(keys);
  channel.close();
}

export function useReviewMedia(frame: RefObject<AnkiCardHandle | null>, html?: string) {
  useEffect(() => {
    if (!html) return;
    const visible = mediaKeys(html);
    if (!visible.size) return;
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = ({ data }) => {
      if (!Array.isArray(data)) return;
      // Never disclose unrelated filenames to a sandboxed card template.
      const matches = data.filter((key) => visible.has(key));
      if (matches.length) frame.current?.refreshMedia(matches.map((key) => key.slice(6)));
    };
    return () => channel.close();
  }, [frame, html]);
}
