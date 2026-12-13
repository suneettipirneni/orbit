import { useEffect, useEffectEvent, useReducer, useState } from "react";
import { flushSync } from "react-dom";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";

export type StudyCard = NonNullable<Commands["studyQueue"]["output"]>;

export function useStudyQueue(id: string) {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const [result, setResult] = useState<{ card: StudyCard | null; revision: number }>();
  const [error, setError] = useState("");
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
    let active = true;
    void request("studyQueue", { id }).then(
      (card) => {
        if (!active) return;
        present(card, () => {
          if (!active) return;
          setResult({ card, revision });
          setError("");
        });
      },
      (e: Error) => {
        if (active) setError(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, [id, revision]);
  return { result, error, refresh };
}
