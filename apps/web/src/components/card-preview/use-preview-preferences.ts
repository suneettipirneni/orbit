import { use, useState } from "react";
import { useValueAction } from "@orbit/react-hooks";
import type { readResult } from "@orbit/react-hooks";
import { request } from "../../lib/api";

export type PreviewPreferences = ReturnType<typeof readResult<{ backOnly: boolean }>>;

export function usePreviewPreferences(initial: PreviewPreferences) {
  const ready = use(initial);
  const [value, setValue] = useState(ready.data?.backOnly ?? false);
  const [error, setError] = useState(ready.error);
  // The keyboard shortcut and checkbox share a single optimistic value and request.
  const {
    displayed: backOnly,
    change,
    pending,
  } = useValueAction(value, async (enabled, signal) => {
    try {
      await request("setPreviewBackOnly", { enabled }, signal);
      if (!signal.aborted) {
        setValue(enabled);
        setError(undefined);
      }
    } catch (reason) {
      if (!signal.aborted) setError((reason as Error).message);
    }
  });
  return { backOnly, change, pending, error };
}
