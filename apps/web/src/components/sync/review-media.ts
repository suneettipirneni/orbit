// A review window can show a question while its picture is still on the
// way. The workspace hears about completed files first. It sends their
// local keys to the review window, which intersects that list with the
// files referenced by the visible face. Only matching filenames reach
// the card frame. This avoids reloading the question for every file in
// a large import and hides unrelated filenames from card scripts.

import type { AnkiCardHandle, RenderedFace } from "@orbit/anki-renderer";
import { mediaKeys, reviewMediaNames, useReviewMediaAvailability } from "@orbit/study-sync/react";
import { useEffect, useState, type RefObject } from "react";
import { request } from "../../lib/api";

// The study window shares the workspace origin and has no sync session
// of its own. Keep card content, paths and credentials off this channel.
const channelName = "orbit:review-media";

export function publishMedia(keys: readonly string[]) {
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(keys);
  channel.close();
}

function check(files: string[], signal: AbortSignal) {
  return request("reviewMediaReady", { names: files }, signal);
}

export function useReviewMedia(
  frame: RefObject<AnkiCardHandle | null>,
  question?: RenderedFace,
  face?: RenderedFace,
) {
  const [revision, installed] = useState(0);
  const { visible, names } = visibleMedia(question, face);
  useEffect(() => {
    if (!visible.size) return;
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = ({ data }) => {
      if (!Array.isArray(data)) return;
      // Never disclose unrelated filenames to a sandboxed card template.
      const matches = data.filter((key) => visible.has(key));
      if (matches.length) {
        frame.current?.refreshMedia(matches.map((key) => key.slice(6)));
        installed((previous) => previous + 1);
      }
    };
    return () => channel.close();
  }, [frame, visible]);
  return useReviewMediaAvailability(names, revision, check);
}

function visibleMedia(question?: RenderedFace, face?: RenderedFace) {
  // A template may omit the question on the back. A missing picture
  // on the front must still pause a timed grade after manual reveal.
  // The prepared back may contain spoilers, so inspect it only on reveal.
  const faces = face?.side === "answer" ? [question, face] : [face];
  const html = faces.map((side) => side?.html ?? "").join("\n");
  const audio = faces.flatMap(
    (side) =>
      side?.audio[side.side].flatMap((tag) => (tag.kind === "file" ? [tag.filename] : [])) ?? [],
  );
  const names = reviewMediaNames(html, audio);
  const visible = mediaKeys(html);
  for (const name of names) visible.add("media:" + name);
  return { names, visible };
}
