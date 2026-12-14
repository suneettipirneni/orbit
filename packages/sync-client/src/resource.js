import { store } from "./store.js";

// A resource owns one local read. Optimistic projections are replayed over
// the latest committed base, so rolling back one edit preserves newer edits.
export function resource(query) {
  const state = store(0);
  const layers = new Map();
  const controller = new AbortController();
  const { signal } = controller;
  let base, view, failure, inflight;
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
        state.publish(state.getSnapshot() + 1);
        if (!loaded) throw error;
      }
    } while (dirty);
  }
  function refresh() {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (!inflight) {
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
  function update(project) {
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
