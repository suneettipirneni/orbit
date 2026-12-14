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
