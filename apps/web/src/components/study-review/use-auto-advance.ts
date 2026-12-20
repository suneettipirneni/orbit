import { useEffect, useEffectEvent } from "react";

interface Options {
  enabled: boolean;
  ready: boolean;
  answer: boolean;
  seconds: number;
  playing: boolean;
  waitForAudio: boolean;
  stop: () => void;
  advance: () => void;
}

/** One action per rendered side; audio may postpone a deadline but never restarts it. */
export function useAutoAdvance(options: Options) {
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
  const stop = useEffectEvent(() => options.stop());
  useEffect(() => {
    if (!options.enabled) return;
    const blur = () => {
      if (!document.hasFocus() || document.hidden) stop();
    };
    const nativeBlur = () => stop();
    window.addEventListener("orbit:study-blur", nativeBlur);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", blur);
    return () => {
      window.removeEventListener("orbit:study-blur", nativeBlur);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", blur);
    };
  }, [options.enabled]);
  useEffect(() => {
    if (!options.enabled || !options.ready || options.seconds <= 0) return;
    const deadline = performance.now() + options.seconds * 1000;
    const timer = window.setInterval(() => {
      if (performance.now() >= deadline && advance(options.answer)) window.clearInterval(timer);
    }, 50);
    return () => window.clearInterval(timer);
  }, [options.enabled, options.ready, options.answer, options.seconds]);
}
