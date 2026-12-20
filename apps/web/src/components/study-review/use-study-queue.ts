import { useTimeout, withCleanup } from "@orbit/react-hooks";
import { useEffect, useEffectEvent, use, useRef, useState } from "react";
import { preload, waitForPreload } from "../../lib/preload";
import type { Commands, PreparedStudyTurn } from "@orbit/contracts";
import type { WebStudy } from "@orbit/contracts/study-review";
import type { readResult } from "@orbit/react-hooks";
import { prepareFace } from "../card-preview/use-preview-face";
import { request } from "../../lib/api";

// Keep the selected answer through the current paint. React can then
// mount the prepared sandbox with a full frame to finish its handshake.
// Hidden windows can stop receiving frames, so bound the handoff.
function finishRatingFrame() {
  if (
    document.hidden ||
    !document.querySelector(".study-grade[data-selected]") ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  return new Promise<void>((resolve) => {
    const done = () => {
      window.clearTimeout(timeout);
      window.cancelAnimationFrame(frame);
      resolve();
    };
    const frame = window.requestAnimationFrame(done);
    const timeout = window.setTimeout(done, 32);
  });
}

export type StudyCard = NonNullable<Commands["studyQueue"]["output"]>;

export type InitialQueue = ReturnType<typeof readResult<StudyCard | null>>;
export type InitialFace = ReturnType<typeof prepareFace> | undefined;
type Presentation = { card: StudyCard | null; revision: number; initialFace: InitialFace };
type QueueView = Presentation & { retiring?: Presentation };

export function useStudyQueue(
  id: string,
  initial: InitialQueue,
  initialFace: InitialFace,
  finish?: () => void,
) {
  const ready = use(initial);
  const [result, setResult] = useState<QueueView>({
    card: ready.data ?? null,
    revision: 0,
    initialFace,
  });
  const [error, setError] = useState(ready.error ?? "");
  const onFinished = useEffectEvent(() => finish?.());
  useEffect(() => {
    if (!result.card && !error) onFinished();
  }, [result.card, error]);

  // A queued refresh may resolve after the prepared turn arrived but
  // before React has committed its render. Compare against the latest
  // published presentation so it cannot trigger a duplicate face load.
  const published = useRef(ready.data?.presentation);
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
      if (card?.preserved && card.presentation === published.current) {
        setResult((previous) => ({ ...previous, card }));
        setError("");
        return;
      }
      // A committed grade already carries the scheduler's chosen card and
      // both faces. Edits and retries still read the current turn normally.
      const initialFace = prepared
        ? preload(Promise.resolve({ data: prepared.face, error: undefined }))
        : card && card.presentation !== published.current
          ? prepareFace(card.cardId, false, signal)
          : undefined;
      // Resolve the in-memory preload before rendering the new turn. Only
      // actual I/O needs a deadline for falling back to the card skeleton.
      if (prepared) await Promise.all([initialFace, finishRatingFrame()]);
      else if (initialFace) await waitForPreload(initialFace, 32);
      if (signal.aborted) return;
      // Once published, a slow face belongs to the mounted turn. Another
      // queue check must not abort it if it preserves that presentation.
      reading.current = null;
      published.current = card?.presentation;
      // A prepared turn has data, but its isolated iframe still needs to
      // render it. Keep exactly one old presentation until the new frame
      // acknowledges the question. Never retain a superseded turn during
      // a sync refresh, session end or manual retry.
      setResult(({ card: old, revision, initialFace: prior }) => ({
        card,
        revision: revision + 1,
        initialFace,
        retiring:
          prepared && old && old.presentation !== card?.presentation
            ? { card: old, revision, initialFace: prior }
            : undefined,
      }));
      setError("");
    } catch (e) {
      if (!signal.aborted) setError((e as Error).message);
    }
  }
  // The web host returns a receipt. Electron delivers the prepared turn
  // by IPC. In both cases a stream of sync notifications must not abort
  // that handoff. Revalidate once for any changes that raced it.
  const handoff = useRef<{ changed: boolean } | null>(null);
  async function advance(
    input:
      | PreparedStudyTurn
      | {
          submit: () => Promise<WebStudy | null>;
          signal: AbortSignal;
          finish: () => void;
        },
  ) {
    reading.current?.abort();
    const pending = { changed: false };
    handoff.current = pending;
    await withCleanup(
      async () => {
        try {
          if ("submit" in input) {
            const receipt = await input.submit();
            if (input.signal.aborted || handoff.current !== pending) return;
            if (receipt?.next === null) {
              pending.changed = false;
              input.finish();
            } else await refresh(receipt?.next);
          } else await refresh(input);
        } catch (error) {
          // The host may have refused a stale grade. Keep the old turn and
          // recheck before accepting more input.
          pending.changed = true;
          throw error;
        }
      },
      () => {
        if (handoff.current === pending) {
          handoff.current = null;
          if (pending.changed && !("signal" in input && input.signal.aborted)) void refresh();
        }
      },
    );
  }

  const changed = useEffectEvent((event: Event) => {
    const prepared = (event as CustomEvent<PreparedStudyTurn | "workspace" | undefined>).detail;
    // This page touched neither the issued face nor the scheduler. Do
    // not abort a face read or mark a pending grade for another lookup.
    if (prepared === "workspace") return;
    if (prepared) void advance(prepared);
    else if (handoff.current) handoff.current.changed = true;
    else void refresh();
  });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    if (!id) return;
    window.addEventListener("orbit:refresh", changed, { signal });
    return () => {
      controller.abort();
      handoff.current = null;
      reading.current?.abort();
    };
  }, [id]);
  // A slow or broken template cannot leave the previous answer covering
  // the error UI. An old timer or ready message cannot dismiss a later turn.
  function release(revision: number) {
    setResult((current) =>
      current.revision === revision && current.retiring
        ? { ...current, retiring: undefined }
        : current,
    );
  }
  useTimeout(result.revision, result.retiring ? 150 : null, release);
  return { result, error, advance, release, refresh: () => refresh(undefined, true) };
}
