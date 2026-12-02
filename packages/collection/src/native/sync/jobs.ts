import type { CoreCollection } from "@orbit/anki-core";
type Job = "signin" | "status" | "sync" | "upload" | "download" | "media";

export function syncJobs(core: CoreCollection) {
  let active: { kind: Job; stopping: boolean; done: Promise<unknown> } | undefined;
  function run<T>(kind: Job, work: () => Promise<T>) {
    if (active) throw Error("Wait for the current sync to finish.");
    const done = Promise.resolve()
      .then(work)
      .finally(() => {
        active = undefined;
      });
    active = { kind, done, stopping: false };
    return done;
  }
  function stop() {
    if (!active) return;
    active.stopping = true;
    core.invoke("AbortSync");
  }
  return {
    run,
    stop,
    get active() {
      return active;
    },
  };
}
