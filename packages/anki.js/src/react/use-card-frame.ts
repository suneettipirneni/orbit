import { useLayoutEffect, useEffect, useImperativeHandle, useRef, type RefObject } from "react";
import type { AnkiCardProps } from "./card-props";
import type { AudioVideoTag, CardSide, RenderedFace } from "../types";

function sendFace(
  props: Pick<
    AnkiCardProps,
    | "face"
    | "onPlay"
    | "onPlaySequence"
    | "onNavigate"
    | "onToggleBackOnly"
    | "presentation"
    | "scheduling"
  >,
  channel: RefObject<MessagePort | null>,
  delivered: RefObject<RenderedFace | null>,
  revision: RefObject<number>,
) {
  const face = props.face;
  if (!channel.current || delivered.current === face) return;
  delivered.current = face;
  const { side, html, bodyClass, night, audio, autoplay, replayQuestionOnAnswer } = face;
  channel.current?.postMessage({
    type: "render",
    revision: ++revision.current,
    side,
    html,
    bodyClass,
    night,
    audio,
    autoplay: props.presentation !== "inline" && autoplay,
    autoplaySequence: face.autoplaySequence,
    replayQuestionOnAnswer,
    scheduling: props.scheduling,
    review: props.presentation === "review",
    inline: props.presentation === "inline",
    stock: face.stock,
    theme: props.presentation === "review" ? document.documentElement.dataset.theme : undefined,
    navigation: !!props.onNavigate,
    previewControls: !!props.onToggleBackOnly,
    nativePlayback: !!(props.onPlay || props.onPlaySequence),
  });
}

export function useCardFrame(props: AnkiCardProps) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const channel = useRef<MessagePort | null>(null);
  const connected = useRef(false);
  const revision = useRef(0);
  const delivered = useRef<RenderedFace | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
    sendFace(props, channel, delivered, revision);
  }, [props]);
  useEffect(
    () => () => {
      channel.current?.close();
    },
    [],
  );
  useImperativeHandle(
    props.ref,
    () => ({
      reveal: () => channel.current?.postMessage({ type: "reveal" }),
      replay: () => channel.current?.postMessage({ type: "replay" }),
      refreshMedia: (names) => channel.current?.postMessage({ type: "media", names }),
    }),
    [],
  );

  // The browser workspace can use a different theme from the OS. A
  // stock face can change palette without rerunning Anki or losing input.
  const stockReview = props.presentation === "review" && !!props.face.stock;
  useEffect(() => {
    if (!stockReview) return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      channel.current?.postMessage({ type: "theme", theme: root.dataset.theme });
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [stockReview]);

  const connect = () => {
    const target = iframe.current?.contentWindow;
    if (!target || connected.current) return;
    connected.current = true;
    const { port1, port2 } = new MessageChannel();
    channel.current = port1;
    port1.onmessage = ({ data }) => {
      if (!data || data.revision !== revision.current) return;
      const current = latest.current;
      if (current.scheduling && data.turn === current.scheduling.turn) {
        if (data.type === "scheduling-result") current.onSchedulingResult?.(data.states);
        if (data.type === "scheduling-error" && typeof data.error === "string")
          current.onSchedulingError?.(data.error);
      }
      if (data.type === "ready") current.onFaceReady?.(current.face);
      if (
        data.type === "reveal" &&
        current.face.side === "question" &&
        typeof data.typedAnswer === "string"
      )
        current.onReveal?.(data.typedAnswer);
      if (
        data.type === "rate" &&
        current.face.side === "answer" &&
        [1, 2, 3, 4].includes(data.rating)
      )
        current.onRate?.(data.rating);
      if (data.type === "height" && Number.isSafeInteger(data.height) && data.height >= 0) {
        if (current.presentation === "review") current.onStudyHeight?.(data.height);
        if (current.presentation === "inline") current.onPreviewHeight?.(data.height);
      }
      if (current.presentation === "review") {
        if (data.type === "auto-advance") current.onAutoAdvance?.();
        if (data.type === "edit") current.onEdit?.();
        if (data.type === "info" && (data.position === "current" || data.position === "previous"))
          current.onShowInfo?.(data.position);
      }
      if (data.type === "playback-state" && typeof data.playing === "boolean")
        current.onPlaybackState?.(data.playing);
      if (data.type === "playback-error" && typeof data.error === "string")
        current.onPlaybackError?.(data.error);
      if (data.type === "preview-back-only") current.onToggleBackOnly?.();
      if (data.type === "navigate" && (data.direction === -1 || data.direction === 1))
        current.onNavigate?.(data.direction);
      if (data.type === "play-sequence" && Array.isArray(data.entries)) {
        const entries: Array<{ tag: AudioVideoTag; side: CardSide; index: number }> = [];
        for (const entry of data.entries) {
          if (
            (entry?.side !== "question" && entry?.side !== "answer") ||
            !Number.isSafeInteger(entry.index) ||
            entry.index < 0
          )
            return;
          const side: CardSide = entry.side;
          const tag = current.face.audio[side][entry.index];
          if (!tag) return;
          entries.push({ tag, side, index: entry.index });
        }
        if (current.onPlaySequence) current.onPlaySequence(entries);
        else for (const entry of entries) current.onPlay?.(entry.tag, entry.side, entry.index);
      }
    };
    port1.start();
    // A sandbox without allow-same-origin has an opaque origin. Limit the channel
    // to this window and its first load. Template navigations never receive a new port.
    target.postMessage("orbit:connect", "*", [port2]);
    sendFace(latest.current, channel, delivered, revision);
  };
  return { iframe, connect };
}
