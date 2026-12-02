import { useEffect, useReducer, useState } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";

export type StudyCard = NonNullable<Commands["studyQueue"]["output"]>;

export function useStudyQueue(id: string) {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const [result, setResult] = useState<{ card: StudyCard | null; revision: number }>();
  const [error, setError] = useState("");
  useEffect(() => {
    window.addEventListener("orbit:refresh", refresh);
    return () => window.removeEventListener("orbit:refresh", refresh);
  }, []);
  useEffect(() => {
    let active = true;
    void request("studyQueue", { id }).then(
      (card) => {
        if (!active) return;
        setResult({ card, revision });
        setError("");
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
