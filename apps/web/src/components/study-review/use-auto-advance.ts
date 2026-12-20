import { useEffect, useEffectEvent } from "react";

import { useEventListener } from "@orbit/ui/hooks/use-event-listener";

interface Options {
  /** Whether this behavior is active. */
  enabled: boolean;
  /** Whether the operation can proceed. */
  ready: boolean;
  /** Whether the answer is visible. */
  answer: boolean;
  /** Duration in seconds. */
  seconds: number;
  /** Whether media playback is active. */
  playing: boolean;
  /** Delay automatic advancement until playback finishes. */
  waitForAudio: boolean;
  /** Stops automatic advancement when focus is lost. */
  stop: () => void;
  /** Performs the next automatic action for this card side. */
  advance: () => void;
}

/** One action per rendered side; audio may postpone a deadline but never restarts it. */
export function useAutoAdvance(options: Options) {
  function blur() {
    if (!document.hasFocus() || document.hidden) options.stop();
  }
  const { enabled } = options;
  useEventListener("window", "orbit:study-blur", () => options.stop(), { enabled });
  useEventListener("window", "blur", blur, { enabled });
  useEventListener("document", "visibilitychange", blur, { enabled });
  const advance = useEffectEvent((answer: boolean) => {
    if (options.answer !== answer) return true;
    // A media update may have invalidated the last readiness check
    // since this timer was armed. Recheck before any automatic action.
    if (!options.enabled || !options.ready) return false;
    if (!document.hasFocus() || document.hidden) {
      options.stop();
      return true;
    }
    if (options.waitForAudio && options.playing) return false;
    options.advance();
    return true;
  });
  useEffect(() => {
    if (!options.enabled || !options.ready || options.seconds <= 0) return;
    const deadline = performance.now() + options.seconds * 1000;
    const timer = window.setInterval(() => {
      if (performance.now() >= deadline && advance(options.answer)) window.clearInterval(timer);
    }, 50);
    return () => window.clearInterval(timer);
  }, [options.enabled, options.ready, options.answer, options.seconds]);
}
