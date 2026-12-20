import { useEffect, useLayoutEffect, useEffectEvent, useRef } from "react";
import type { AnkiCardProps } from "./card-props";
import { useCardFrame } from "./use-card-frame";

// Electron supports atomic DOM moves ahead of this workspace's lib.dom.
function canMove(parent: HTMLElement): parent is HTMLElement & {
  moveBefore(node: Node, before: Node | null): void;
} {
  return "moveBefore" in parent && typeof parent.moveBefore === "function";
}

function emptyFrame(url: string) {
  const frame = document.createElement("iframe");
  frame.allow = "autoplay";
  frame.sandbox.add("allow-scripts");
  frame.referrerPolicy = "no-referrer";
  frame.style.cssText = "display:block;width:100%;height:100%;border:0";
  const loaded = new Promise<void>((done) =>
    frame.addEventListener("load", () => done(), { once: true }),
  );
  frame.src = url;
  return { frame, loaded };
}

let started = false;
let expiry: number | undefined;
let prepared: ReturnType<typeof emptyFrame> | undefined;

// Only the stock, empty sandbox is loaded on intent. It receives no channel,
// template HTML, scheduling state or audio until the first card mounts.
export function prepareReviewFrame(url: string) {
  if (!started) reserve(url);
}

// Start only after the visible preview is ready. Cancelling a fast visit
// before idle should not compete with navigation or start a second frame.
export function prepareInlineFrame(url: string) {
  if (!window.requestIdleCallback || !canMove(document.body)) return;
  const idle = window.requestIdleCallback(() => reserve(url, true));
  return () => window.cancelIdleCallback(idle);
}

function reserve(url: string, temporary = false) {
  if (!canMove(document.body) || prepared) return;
  prepared = emptyFrame(url);
  prepared.frame.style.display = "none";
  document.body.append(prepared.frame);
  // Keep at most one unused sandbox for a short browsing burst. It has
  // never received a card, a message channel or any user data.
  if (temporary)
    expiry = window.setTimeout(() => {
      prepared?.frame.remove();
      prepared = undefined;
    }, 15000);
}

// Consume the reservation atomically outside the compiled component. The
// compiler can inline an alias of a mutable binding past its reset.
function mountReviewFrame(parent: HTMLDivElement, url: string) {
  started = true;
  window.clearTimeout(expiry);
  const slot = prepared;
  prepared = undefined;
  // Re-check the frame URL. A profile or network-policy change creates
  // a new server. Never use a sandbox from the previous origin.
  const reuse = slot && slot.frame.src === url && slot.frame.isConnected && canMove(parent);
  const { frame, loaded } = reuse ? slot : emptyFrame(url);
  if (reuse) {
    // Reparent without reloading the frame or restarting its renderer.
    parent.moveBefore(frame, null);
    frame.style.display = "block";
  } else {
    slot?.frame.remove();
    parent.append(frame);
  }
  return { frame, loaded };
}

function useReviewFrame(props: AnkiCardProps) {
  const host = useRef<HTMLDivElement>(null);
  const { iframe: iframeRef, connect } = useCardFrame(props);

  // A new card needs a fresh sandbox. Load just the empty runtime while the
  // answer is visible. Grading still determines the next card and its origin.
  useEffect(() => {
    if (
      props.presentation !== "review" ||
      props.face.side !== "answer" ||
      !window.requestIdleCallback
    )
      return;
    const idle = window.requestIdleCallback(() => reserve(props.frameUrl));
    return () => window.cancelIdleCallback(idle);
  }, [props.face.side, props.frameUrl, props.presentation]);
  const onLoad = useEffectEvent(connect);
  useLayoutEffect(() => {
    const parent = host.current!;
    const { frame, loaded } = mountReviewFrame(parent, props.frameUrl);
    iframeRef.current = frame;
    void loaded.then(() => {
      if (iframeRef.current === frame) onLoad();
    });
    return () => {
      iframeRef.current = null;
      frame.remove();
    };
  }, [props.frameUrl, iframeRef]);
  useLayoutEffect(() => {
    const frame = iframeRef.current!;
    frame.title = frame.name = props.title ?? "Flashcard";
  }, [iframeRef, props.title]);

  return host;
}

export function ReviewFrame(props: AnkiCardProps) {
  const host = useReviewFrame(props);
  return (
    <div
      ref={host}
      className={props.className}
      style={{ width: "100%", height: "100%", ...props.style }}
    />
  );
}
