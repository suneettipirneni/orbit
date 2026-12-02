import { useEffect, useEffectEvent } from "react";

export interface ExitGuard {
  label: string;
  dirty: boolean;
  busy: boolean;
}
const guards = new Set<() => ExitGuard>();

export function currentExitGuards() {
  return [...guards].map((read) => read()).filter((guard) => guard.dirty || guard.busy);
}

/** Register unsaved work without changing the editor's normal navigation behavior. */
export function useExitGuard(label: string, dirty: boolean, busy = false) {
  const read = useEffectEvent(() => ({ label, dirty, busy }));
  useEffect(() => {
    const guard = () => read();
    guards.add(guard);
    return () => {
      guards.delete(guard);
    };
  }, []);
}
