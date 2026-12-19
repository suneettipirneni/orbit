import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { PatchDecision, PatchPreview } from "@orbit/contracts";
import { request } from "../../lib/api";

// Keep the file-open listener ready without mounting the patch grid at launch.
const Review = lazy(() => import("./patch-review"));

export function PatchInbox({ refresh }: { refresh: () => void }) {
  const [preview, set] = useState<PatchPreview | null>(null);
  const [error, fail] = useState("");
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    return request("studyPatchPreview", {}, controller.signal).then(
      (next) => {
        if (!controller.signal.aborted) set(next);
      },
      (e) => {
        if (!controller.signal.aborted) fail(e.message);
      },
    );
  }, []);
  useEffect(() => {
    window.addEventListener("orbit:studyPatch", load);
    void load();
    return () => {
      window.removeEventListener("orbit:studyPatch", load);
      pending.current?.abort();
    };
  }, [load]);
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
  return preview ? (
    <Suspense fallback={null}>
      <Review key={preview.token} preview={preview} error={error} decide={decide} />
    </Suspense>
  ) : error ? (
    <p role="alert">{error}</p>
  ) : null;
}
