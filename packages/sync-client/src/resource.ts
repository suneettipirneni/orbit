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

import { store } from "./store.ts";

import type { LiveQuery, Resource } from "./types.ts";

type Projection<T> = (current: T) => T;
export interface CachedResource<T> extends Resource<T> {
  readonly dependencies: ReadonlySet<string>;
  readonly active: boolean;
  dispose(): void;
}

// A resource owns one local read. Optimistic projections are replayed over
// the latest committed base, so rolling back one edit preserves newer edits.
export function resource<T>(query: LiveQuery<T>): CachedResource<T> {
  const state = store(0);
  const layers = new Map<symbol, Projection<T>>();
  const controller = new AbortController();
  const { signal } = controller;
  let base: T, view: T, failure: unknown, inflight: Promise<void> | undefined;
  let dirty = false,
    loaded = false;
  function publish() {
    let next = base;
    for (const project of layers.values()) next = project(next);
    view = next;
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
        base = result;
        loaded = true;
        failure = undefined;
        publish();
      } catch (error) {
        if (signal.aborted) throw error;
        if (dirty) continue;
        failure = error;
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
        if (!loaded && query.initialErrorValue !== undefined) {
          base = query.initialErrorValue;
          loaded = true;
          publish();
          continue;
        }
        state.publish(state.getSnapshot() + 1);
        if (!loaded) throw error;
      }
    } while (dirty);
  }
  function refresh() {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (!inflight) {
      // A subscriber can invalidate after the last publish but before this
      // promise settles. At that point load() has left its loop. Check dirty
      // again after releasing inflight or that invalidation has no reader.
      inflight = load().finally(() => {
        inflight = undefined;
        if (dirty && !signal.aborted) void refresh().catch(() => {});
      });
    }
    return inflight;
  }
  const ready = refresh();
  // A command can return enough data to update the view without another
  // read. Any older read must be discarded before it can overwrite this.
  function update(project: Projection<T>) {
    if (!loaded || signal.aborted) throw Error("Load a local snapshot before editing.");
    base = project(base);
    if (inflight) dirty = true;
    publish();
  }
  // A speculative preload may never acquire a reader.
  void ready.catch(() => {});
  return {
    key: query.key,
    ready,
    refresh,
    update,
    dependencies: new Set(query.dependencies ?? []),
    get hasValue() {
      return loaded;
    },
    get active() {
      return state.observed || layers.size > 0 || !!inflight;
    },
    getSnapshot() {
      if (!loaded) throw Error("Await resource.ready before reading a local snapshot.");
      return view;
    },
    getError: () => failure,
    subscribe: state.subscribe,
    invalidate() {
      dirty = true;
      return refresh();
    },
    dispose() {
      controller.abort();
      layers.clear();
      state.clear();
    },
    optimistic(project) {
      if (!loaded || signal.aborted) throw Error("Load a local snapshot before editing.");
      const id = Symbol();
      layers.set(id, project);
      try {
        publish();
      } catch (error) {
        layers.delete(id);
        throw error;
      }
      return (commit) => {
        if (!layers.delete(id)) return;
        if (commit) update(commit);
        else publish();
      };
    },
  };
}
