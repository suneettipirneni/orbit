import { useEffect, useRef, useState, type ReactElement } from "react";
import { useButtonAction } from "@orbit/react-hooks";
import { request } from "../../lib/api";

const loadReview = () => import("./web-review");

// Keep the workspace and its sync connection mounted while the review
// surface owns focus. Load the reviewer in parallel with the first turn.
export function useWebStudy(report: (message: string) => void) {
  const [screen, show] = useState<ReactElement>();
  const { run } = useButtonAction();
  const returning = useRef<{ trigger: Element | null; query?: string } | null>(null);
  useEffect(() => {
    const target = returning.current;
    if (screen || !target) return;
    returning.current = null;
    if (target.query) {
      window.dispatchEvent(new CustomEvent("orbit:browse", { detail: target.query }));
    } else if (target.trigger instanceof HTMLElement && target.trigger.isConnected) {
      target.trigger.focus({ preventScroll: true });
    }
  }, [screen]);

  function start(deckId: number) {
    const trigger = document.activeElement;
    return run(async (signal) => {
      try {
        const [{ WebReview, openReview }, first] = await Promise.all([
          loadReview(),
          request("startWebStudy", { deckId }, signal),
        ]);
        const initial = await openReview(first);
        if (signal.aborted) return;
        function exit(query?: string) {
          returning.current = { trigger, query };
          show(undefined);
        }
        show(<WebReview initial={initial} exit={exit} />);
      } catch (reason) {
        if (!signal.aborted)
          report(reason instanceof Error ? reason.message : "Could not start study.");
      }
    });
  }
  return { start, screen };
}
