import { useEffect, useEffectEvent, lazy, Suspense, useState } from "react";
import { useLatestRequest } from "@orbit/react-hooks";
import type { PatchDecision, PatchPreview } from "@orbit/contracts";
import { request } from "../../lib/api";

// Keep the file-open listener ready without mounting the patch grid at launch.
const Review = lazy(() => import("./patch-review"));

interface PatchInboxProps {
  /** Reloads the current view after a change. */
  refresh: () => void;
}

function usePatchInbox(refresh: PatchInboxProps["refresh"]) {
  const [preview, set] = useState<PatchPreview | null>(null);
  const [error, fail] = useState("");
  const pending = useLatestRequest(null);
  const load = () => {
    const signal = pending.begin();
    return request("studyPatchPreview", {}, signal).then(
      (next) => {
        if (!signal.aborted) set(next);
      },
      (e) => {
        if (!signal.aborted) fail(e.message);
      },
    );
  };
  const onPatch = useEffectEvent(load);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    window.addEventListener("orbit:studyPatch", onPatch, { signal });
    void onPatch();
    return () => controller.abort();
  }, []);
  async function decide(input: PatchDecision) {
    fail("");
    try {
      await request("decideStudyPatch", input);
      if (input.action !== "cancel") refresh();
    } catch (e) {
      fail((e as Error).message);
    }
    await load();
  }

  return { preview, error, decide };
}

export function PatchInbox({ refresh }: PatchInboxProps) {
  const { preview, error, decide } = usePatchInbox(refresh);
  return preview ? (
    <Suspense fallback={null}>
      <Review key={preview.token} preview={preview} error={error} decide={decide} />
    </Suspense>
  ) : error ? (
    <p role="alert">{error}</p>
  ) : null;
}
