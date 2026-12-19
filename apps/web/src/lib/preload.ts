import type { ReactPromise } from "react";

// React's use() can read a fulfilled ReactPromise on the very first render.
// Without the status, even an already completed preload suspends for a turn.
export function preload<T>(promise: Promise<T>): Promise<T> & ReactPromise<T> {
  const result: Promise<T> & ReactPromise<T> = Object.assign(promise, {
    status: "pending" as const,
  });
  void promise.then(
    (value) => {
      Object.assign(result, { status: "fulfilled", value });
    },
    (reason: unknown) => {
      Object.assign(result, { status: "rejected", reason });
    },
  );
  return result;
}

// A value already in memory can be consumed during this render, before
// promise reactions run. Keep React's thenable protocol in one place.
export function fulfilled<T>(value: T) {
  return Object.assign(Promise.resolve(value), { status: "fulfilled" as const, value });
}

export async function waitForPreload(read: Promise<unknown>, budget: number) {
  let timeout: number | undefined;
  await Promise.race([
    read,
    new Promise<void>((resolve) => {
      timeout = window.setTimeout(resolve, budget);
    }),
  ]);
  window.clearTimeout(timeout);
}
