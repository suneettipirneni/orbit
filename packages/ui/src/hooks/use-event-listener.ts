import { createContext, useContext, useEffect, useEffectEvent, type RefObject } from "react";

// A mounted but inactive workspace must release global shortcuts.
export const EventScope = createContext(true);

type ElementRef = RefObject<HTMLElement | null>;
type Target = "window" | "document" | ElementRef;
interface ListenerOptions {
  /** Subscribe during capture, before the target receives the event. */
  capture?: boolean;
  /** Detach the listener while its feature is inactive. */
  enabled?: boolean;
}

// Resolve browser globals and mounted refs only after commit. Pass a ref
// owned by the component that mounts the element for its lifetime.
export function useEventListener<K extends keyof WindowEventMap>(
  target: "window",
  type: K,
  listener: (event: WindowEventMap[K]) => void,
  options?: ListenerOptions,
): void;
export function useEventListener<K extends keyof DocumentEventMap>(
  target: "document",
  type: K,
  listener: (event: DocumentEventMap[K]) => void,
  options?: ListenerOptions,
): void;
export function useEventListener<K extends keyof HTMLElementEventMap>(
  target: ElementRef,
  type: K,
  listener: (event: HTMLElementEventMap[K]) => void,
  options?: ListenerOptions,
): void;
export function useEventListener(
  target: "window",
  type: `orbit:${string}`,
  listener: (event: Event) => void,
  options?: ListenerOptions,
): void;
export function useEventListener(
  target: Target,
  type: string,
  listener: (event: Event) => void,
  { capture = false, enabled = true }: ListenerOptions = {},
) {
  const active = useContext(EventScope);
  const handle = useEffectEvent(listener);
  useEffect(() => {
    if (!enabled || !active) return;
    const node = target === "window" ? window : target === "document" ? document : target.current;
    if (!node) return;
    const receive = (event: Event) => handle(event);
    node.addEventListener(type, receive, capture);
    return () => node.removeEventListener(type, receive, capture);
  }, [target, type, capture, enabled, active]);
}
