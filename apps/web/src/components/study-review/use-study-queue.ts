import { use, useEffect, useEffectEvent, useReducer, useState } from "react";
import { flushSync } from "react-dom";
import type { Commands } from "@orbit/contracts";
import type { readResult } from "@orbit/react-hooks";
import { request } from "../../lib/api";

export type StudyCard = NonNullable<Commands["studyQueue"]["output"]>;

export type InitialQueue = ReturnType<typeof readResult<StudyCard | null>>;
export function useStudyQueue(id: string, initial: InitialQueue) {
  const ready = use(initial);
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const [result, setResult] = useState({ card: ready.data ?? null, revision: 0 });
  const [error, setError] = useState(ready.error ?? "");
  const present = useEffectEvent((card: StudyCard | null, commit: () => void) => {
    if (
      card &&
      result?.card &&
      card.presentation !== result.card.presentation &&
      document.startViewTransition &&
      matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      // Keep only a picture of the outgoing card. Its frame, audio and shortcuts
      // are disposed immediately, while the new sandbox loads independently.
      document.startViewTransition(() => flushSync(commit));
    } else {
      commit();
    }
  });
  useEffect(() => {
    window.addEventListener("orbit:refresh", refresh);
    return () => window.removeEventListener("orbit:refresh", refresh);
  }, []);
  useEffect(() => {
    if (!revision) return;
    const controller = new AbortController();
    const { signal } = controller;
    void request("studyQueue", { id }, signal).then(
      (card) => {
        if (signal.aborted) return;
        present(card, () => {
          if (signal.aborted) return;
          setResult({ card, revision });
          setError("");
        });
      },
      (e: Error) => {
        if (!signal.aborted) setError(e.message);
      },
    );
    return () => controller.abort();
  }, [id, revision]);
  return { result, error, refresh };
}
