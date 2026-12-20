import { withCleanup } from "./with-cleanup";
import { useLayoutEffect, useOptimistic, useRef, useTransition } from "react";

export type ButtonAction = (signal: AbortSignal) => void | Promise<unknown>;

function isPromise(value: unknown): value is PromiseLike<unknown> {
  return value != null && typeof (value as PromiseLike<unknown>).then === "function";
}

// Both platforms claim the activation synchronously. A second press can arrive
// before React commits the disabled prop, including from a keyboard shortcut.
export function useButtonAction() {
  const [pending, start] = useTransition();
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);

  function claim() {
    if (pending || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    return controller;
  }
  function activate(handler?: () => unknown, action?: ButtonAction) {
    const controller = claim();
    if (!controller) return false;
    let result: unknown;
    try {
      if (handler) result = handler();
    } catch (error) {
      active.current = null;
      throw error;
    }
    if (!action && !isPromise(result)) {
      active.current = null;
      return true;
    }
    start(async () => {
      await withCleanup(
        async () => {
          try {
            if (isPromise(result)) await result;
            if (action) {
              if (!controller.signal.aborted) await action(controller.signal);
            }
          } catch (error) {
            if (!controller.signal.aborted) throw error;
          }
        },
        () => {
          active.current = null;
        },
      );
    });
    return true;
  }
  // Composite controls (forms, shortcuts, toolbar groups) can share a
  // claim and pass the original promise back to the initiating button.
  function run<T>(action: (signal: AbortSignal) => Promise<T>) {
    let work: Promise<T> | undefined;
    activate(undefined, (signal) => {
      work = action(signal);
      return work;
    });
    return work;
  }
  // A native dialog can wait for further React actions (confirmation, paging,
  // dismissal). Holding a transition open here would entangle those actions.
  async function openDialog(action: ButtonAction) {
    const controller = claim();
    if (!controller) return;
    await withCleanup(
      async () => {
        await action(controller.signal);
      },
      () => {
        active.current = null;
      },
    );
  }
  return { pending, activate, run, openDialog };
}

export type RunAction = ReturnType<typeof useButtonAction>["run"];

// When a command produces a report, expose its live promise to Suspense.
// The optimistic source disappears on completion, including failed retries.
export function useReportAction() {
  const { pending, run } = useButtonAction();
  const [source, show] = useOptimistic<Promise<unknown> | undefined>(undefined);
  function execute(action: (signal: AbortSignal) => Promise<void>) {
    return run((signal) => {
      const task = action(signal);
      show(task);
      return task;
    });
  }
  return { pending, source, execute };
}
