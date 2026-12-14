import type { CoreCollection, openMediaJournal } from "@orbit/anki-core";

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
    async stage(rpc: ReturnType<typeof openMediaJournal>, review: string[]) {
      const { jobs, pending } = await read<Page>("mediaJobs", { review });
      if (!jobs.length) return false;
      const { ids } = await rpc<{ ids: string[] }>("stage", { jobs });
      // A crash on either side of this call is safe. The media journal
      // remembers each job ID in the same commit as its encrypted chunks.
      await read("finishMediaJobs", { ids });
      return pending > ids.length;
    },
  };
}
