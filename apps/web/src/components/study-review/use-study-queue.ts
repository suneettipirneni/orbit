import { use, useEffect, useEffectEvent, useRef, useState } from "react";
import { preload, waitForPreload } from "../../lib/preload";
import type { Commands, PreparedStudyTurn } from "@orbit/contracts";
import type { readResult } from "@orbit/react-hooks";
import { prepareFace } from "../card-preview/use-preview-face";
import { request } from "../../lib/api";

export type StudyCard = NonNullable<Commands["studyQueue"]["output"]>;

export type InitialQueue = ReturnType<typeof readResult<StudyCard | null>>;
export type InitialFace = ReturnType<typeof prepareFace> | undefined;
export function useStudyQueue(id: string, initial: InitialQueue, initialFace: InitialFace) {
  const ready = use(initial);
  const [result, setResult] = useState({ card: ready.data ?? null, revision: 0, initialFace });
  const [error, setError] = useState(ready.error ?? "");
  const reading = useRef<AbortController | null>(null);

  async function refresh(prepared?: PreparedStudyTurn, resume = false) {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    const { signal } = controller;
    try {
      const card = prepared?.card ?? (await request("studyQueue", { id, resume }, signal));
      if (signal.aborted) return;
      // The native owner revalidated the turn. Replacing the face here
      // would lose typed input, scroll position and the revealed answer.
      if (card?.preserved && card.presentation === result.card?.presentation) {
        setResult((previous) => ({ ...previous, card }));
        setError("");
        return;
      }
      // A committed grade already carries the scheduler's chosen card and
      // both faces. Edits and retries still read the current turn normally.
      const initialFace = prepared
        ? preload(Promise.resolve({ data: prepared.face, error: undefined }))
        : card && card.presentation !== result.card?.presentation
          ? prepareFace(card.cardId, false, signal)
          : undefined;
      // Resolve the in-memory preload before rendering the new turn. Only
      // actual I/O needs a deadline for falling back to the card skeleton.
      if (prepared) await initialFace;
      else if (initialFace) await waitForPreload(initialFace, 32);
      if (signal.aborted) return;
      // Once published, a slow face belongs to the mounted turn. Another
      // queue check must not abort it if it preserves that presentation.
      reading.current = null;
      setResult((previous) => ({ card, revision: previous.revision + 1, initialFace }));
      setError("");
    } catch (e) {
      if (!signal.aborted) setError((e as Error).message);
    }
  }
  const changed = useEffectEvent((event: Event) => {
    void refresh((event as CustomEvent<PreparedStudyTurn | undefined>).detail);
  });
  useEffect(() => {
    window.addEventListener("orbit:refresh", changed);
    return () => {
      reading.current?.abort();
      window.removeEventListener("orbit:refresh", changed);
    };
  }, [id]);
  return { result, error, advance: refresh, refresh: () => refresh(undefined, true) };
}
