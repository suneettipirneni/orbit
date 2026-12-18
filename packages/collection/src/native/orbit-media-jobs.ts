// A note can commit just before shutdown. If we removed its file job
// when we read it, a crash before the worker saved the bytes would lose
// the upload. Read first, stage in the media database, then remove only
// those jobs the worker acknowledged. Repeating a stage is safe because
// the worker remembers the IDs it already handled.

import type { CoreCollection } from "@orbit/anki-core";

type Page = { jobs: unknown[]; pending: number };

// Only small descriptors pass through the collection owner. The other
// backend verifies the archived bytes and seals them off the command queue.
export function mediaJobs(core: CoreCollection, local: <T>(fn: () => T) => Promise<T>) {
  const read = <T>(action: string, input: object = {}) =>
    local(() => core.invoke<T>("OrbitSync", { action, ...input }));
  return {
    async count() {
      return (await read<{ pending: number }>("mediaJobCount")).pending;
    },
    batch: (review: string[]) => read<Page>("mediaJobs", { review }),
    finish: (ids: string[]) => read("finishMediaJobs", { ids }),
  };
}
