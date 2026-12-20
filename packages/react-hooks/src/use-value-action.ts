import { withCleanup } from "./with-cleanup";
import { startTransition, useActionState, useLayoutEffect, useOptimistic, useRef } from "react";

export type ValueAction<T> = (next: T, signal: AbortSignal) => void | Promise<void>;
export type ChangeProps<T, Event extends string = "onChange"> =
  | (Record<Event, (next: T) => void> & { changeAction?: never })
  | (Partial<Record<Event, never>> & { changeAction: ValueAction<T> });

// Abort at dispatch time, before React starts the next queued Action. A native
// operation may finish anyway, so skip superseded entries and ignore stale errors.
export function useLatestAction<T>(action: ValueAction<T>, optimistic?: (next: T) => void) {
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);
  const [, submit, pending] = useActionState(
    async (_state: null, { next, signal }: { next: T; signal: AbortSignal }) => {
      if (signal.aborted) return null;
      await withCleanup(
        async () => {
          try {
            await action(next, signal);
          } catch (error) {
            if (!signal.aborted) throw error;
          }
        },
        () => {
          if (active.current?.signal === signal) active.current = null;
        },
      );
      return null;
    },
    null,
  );

  function change(next: T) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    startTransition(() => {
      optimistic?.(next);
      submit({ next, signal: controller.signal });
    });
  }
  return { change, pending };
}

export function useValueAction<T>(value: T, action?: ValueAction<T>) {
  const [displayed, show] = useOptimistic(value);
  const { change, pending } = useLatestAction<T>(
    (next, signal) => action?.(next, signal),
    (next) => show(() => next),
  );
  return { displayed, change, pending };
}
