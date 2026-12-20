import { useMemo, useCallback } from "react";
import { useAsyncRead } from "@orbit/react-hooks";

// Keep a local file check off the rendering path. Only automatic actions
// must wait for it. A student can read, reveal or rate the card at any
// time. Plain text has no attachments and needs no bridge call.
//
//   show question -> check files -> missing -> offer to bury
//                       ^                         |
//                       +--- installation event --+
//
// A check for a previous face can finish after the next card arrives.
// Include the face's file list and the installation revision in the
// read identity. Never let an old success authorize a new timed grade.
export function useReviewMediaAvailability(
  names: string[],
  revision: number,
  check: (files: string[], signal: AbortSignal) => Promise<boolean>,
) {
  const key = useMemo(() => ({ names, revision }), [names, revision]);
  const read = useCallback(
    async (input: typeof key, signal: AbortSignal) => {
      // Bound each request so a large custom template cannot monopolize
      // the collection owner. Stop as soon as one required file is absent.
      for (let i = 0; i < input.names.length; i += 64) {
        if (signal.aborted || !(await check(input.names.slice(i, i + 64), signal))) return false;
      }
      return true;
    },
    [check],
  );
  const { data, error } = useAsyncRead(read, key, undefined, { enabled: names.length > 0 });
  return {
    ready: !names.length || data === true,
    warning: error
      ? "Couldn’t check this card’s media."
      : data === false
        ? "Some media is unavailable on this device."
        : "",
  };
}
