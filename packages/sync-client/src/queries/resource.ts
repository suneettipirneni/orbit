// A resource is a local result that several screens can watch. A layer
// is a function predicting how an edit will change it before the database
// responds. Removing a layer discards only that prediction.
//
// Store the last known database value (base) separately from what the
// screen shows (view). Running a projection in getSnapshot could make
// two consecutive reads appear different to useSyncExternalStore.
//
//   event                       base       layers       published view
//   first local read              4          -                4
//   optimistic A adds one         4          A                5
//   optimistic B adds two         4          A,B              7
//   refresh reads new count       8          A,B             11
//   local command A fails         8          B               10
//
// Restoring the value from before A would lose both B and the refresh.
// Projections must therefore be pure and safe to run repeatedly. Commands
// that depend on each other's receipts should share a mutation lane.

import { store } from "../store.ts";

import type { LiveQuery, Resource, RowBatch } from "./types.ts";

type Projection<T> = (current: T) => T;
export interface CachedResource<T> extends Resource<T> {
  /** Change keys that invalidate this cached result. */
  readonly dependencies: ReadonlySet<string>;
  /** Whether the cache entry is still in use. */
  readonly active: boolean;
  /** Keep refreshing this query after its last subscriber leaves. */
  readonly refreshWhenInactive: boolean;
  /** Whether a read is in progress. */
  readonly loading: boolean;
  /** Applies a committed batch of row changes. */
  commitRows(tables: readonly string[], rows: RowBatch): void;
  /** Registers a listener for committed changes. */
  observe(): void;
  /** Releases resources owned by this instance. */
  dispose(): void;
}

// A resource owns one local read. Optimistic projections are replayed over
// the latest committed base, so rolling back one edit preserves newer edits.
// Every reason to keep a page alive has a matching release point.
// We notify the cache when a read settles, a listener detaches or a
// prediction is removed. Other readers can still be using that page,
// so the cache checks active before it disposes anything.
export function resource<T>(
  query: LiveQuery<T>,
  released: () => void,
  current: () => Resource<T>,
): CachedResource<T> {
  const state = store(0);
  const layers = new Map<symbol, Projection<T>>();
  const controller = new AbortController();
  const { signal } = controller;
  let snapshot: { base: T; view: T } | undefined;
  // A promise can reject with undefined. Even then, a fallback snapshot
  // isn't a trusted baseline for incremental row updates.
  let failure: { error: unknown } | undefined;
  let inflight: Promise<void> | undefined;
  let ready: Promise<void>;
  let dirty = false;
  function baseForEdit() {
    if (!snapshot || signal.aborted) throw Error("Load a local snapshot before editing.");
    return snapshot.base;
  }
  function publish(base: T) {
    // A peer edit may make a pending prediction impossible to apply.
    // Save the new durable base for rollback, but leave the previous
    // view intact until every prediction succeeds. Subscribers should
    // never see an intermediate value with the predictions stripped.
    if (snapshot) snapshot.base = base;
    let view = base;
    for (const project of layers.values()) view = project(view);
    snapshot = { base, view };
    state.publish(state.getSnapshot() + 1);
  }
  async function load() {
    do {
      dirty = false;
      try {
        // If a commit arrived mid-read, skip this result entirely. All
        // callers keep the same promise until a clean read completes.
        const result = await query.load(signal);
        if (signal.aborted) throw signal.reason;
        if (dirty) continue;
        failure = undefined;
        publish(result);
      } catch (error) {
        if (signal.aborted) throw error;
        if (dirty) continue;
        failure = { error };
        // Only this point knows which reads actually reached the screen.
        // A loader can finish successfully and still be discarded because
        // an edit arrived mid-read. In that case the next failed read is
        // still the first result, so the screen still needs its retry UI.
        //
        //   cold failure -> initialErrorValue + error -> retry on same handle
        //   warm failure -> previous view     + error -> no blank screen
        //
        // Keep a successful snapshot's exact reference on failure. Readers
        // subscribed only to data should not rerender for an error change.
        if (!snapshot && query.initialErrorValue !== undefined) {
          publish(query.initialErrorValue);
          continue;
        }
        state.publish(state.getSnapshot() + 1);
        if (!snapshot) throw error;
      }
    } while (dirty);
  }
  function refresh() {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (!inflight) {
      // A local loader can synchronously announce a commit. Give that
      // invalidation the current promise to join before calling load().
      let start!: (read: Promise<void>) => void;
      inflight = new Promise<void>((resolve) => {
        start = resolve;
      }).finally(() => {
        // An edit can arrive after load leaves its loop but before this
        // promise settles. Release the old read before starting another.
        inflight = undefined;
        if (dirty && !signal.aborted) void refresh().catch(() => {});
        else if (!signal.aborted) released();
      });
      // A rejected promise stays rejected forever. A peer commit can
      // start another read on this same handle before the screen opens.
      //
      //   first read fails -> retry in progress -> first usable value
      //   ready = rejected    ready = retry        keep it through refreshes
      //
      // React and client.read() must join that retry. Once a snapshot
      // exists, background work must never suspend the screen again.
      if (!snapshot) ready = inflight;
      start(load());
    }
    return inflight;
  }
  // A command can return enough data to update the view without another
  // read. Any older read must be discarded before it can overwrite this.
  function update(project: Projection<T>) {
    const base = project(baseForEdit());
    if (inflight) dirty = true;
    publish(base);
  }
  function commit(project?: (base: T) => T | undefined) {
    if (signal.aborted) return;
    // Only patch a known baseline. A read racing this commit might
    // already include it, so discard that read and retry instead of
    // inserting the same row twice. Never project over optimistic UI.
    if (snapshot && !inflight && failure === undefined && project) {
      const next = project(snapshot.base);
      if (next === snapshot.base) return;
      if (next !== undefined) {
        publish(next);
        return;
      }
    }
    dirty = true;
    void refresh().catch(() => {});
  }
  return {
    commitRows(tables, rows) {
      const project = query.projectRows;
      commit(project && ((base) => project(base, tables, rows)));
    },
    key: query.key,
    current,
    get ready() {
      return ready;
    },
    refresh,
    update,
    dependencies: new Set(query.dependencies ?? []),
    refreshWhenInactive: query.refreshWhenInactive ?? true,
    get hasValue() {
      return snapshot !== undefined;
    },
    get loading() {
      return !!inflight;
    },
    get active() {
      return state.observed || layers.size > 0 || !!inflight;
    },
    getSnapshot() {
      if (signal.aborted) throw Error("This page expired. Reacquire it with resource.current().");
      if (!snapshot) throw Error("Await resource.ready before reading a local snapshot.");
      return snapshot.view;
    },
    getError: () => failure?.error,
    subscribe(listener) {
      const detach = state.subscribe(listener);
      return () => {
        detach();
        released();
      };
    },
    invalidate() {
      dirty = true;
      return refresh();
    },
    observe() {
      if (!query.observe) return;
      const stop = query.observe(commit);
      signal.addEventListener("abort", stop, { once: true });
    },
    dispose() {
      // React may still hold handles in its transition queue after
      // moving past those pages. Dropping the cache entry alone would
      // leave the whole result reachable through each handle's closure.
      // Keep only enough to reacquire a page if it is visited again.
      snapshot = undefined;
      failure = undefined;
      controller.abort();
      layers.clear();
      state.clear();
    },
    optimistic(project) {
      const base = baseForEdit();
      const id = Symbol();
      layers.set(id, project);
      try {
        publish(base);
      } catch (error) {
        layers.delete(id);
        released();
        throw error;
      }
      return (commit) => {
        if (!layers.delete(id)) return;
        try {
          if (commit) update(commit);
          else publish(baseForEdit());
        } finally {
          released();
        }
      };
    },
  };
}
