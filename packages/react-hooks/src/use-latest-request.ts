import { useLayoutEffect, useRef } from "react";

// A new interaction supersedes the previous one immediately. A scope
// change also retires work, even if the user makes no further selection.
export function useLatestRequest(scope: unknown, revision?: number) {
  const pending = useRef<{ scope: unknown; revision?: number; controller: AbortController } | null>(
    null,
  );
  useLayoutEffect(
    () => () => {
      const active = pending.current;
      if (active && Object.is(active.scope, scope) && active.revision === revision)
        active.controller.abort();
    },
    [scope, revision],
  );
  function cancel() {
    pending.current?.controller.abort();
  }
  function begin() {
    cancel();
    const controller = new AbortController();
    pending.current = { scope, revision, controller };
    return controller.signal;
  }
  return { begin, cancel };
}
