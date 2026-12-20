import type { Call, Commands } from "@orbit/contracts";
// A restore replaces the collection and its WAL. Drain outstanding reads before
// the owner closes its connection and keep the path idle until it reopens.
export function collectionReads(call: Call) {
  const active = new Set<Promise<unknown>>();
  let suspensions = 0;
  async function run<T>(operation: () => Promise<T>) {
    if (suspensions) throw Error("The collection is being replaced.");
    const read = operation();
    active.add(read);
    try {
      return await read;
    } finally {
      active.delete(read);
    }
  }
  return {
    run,
    /**
     * The callback may run twice when the revision or study day changes.
     * Keep it read-only. Request includeRevision for reads that combine
     * several snapshots, and includeStudyTiming for scheduler day boundaries.
     */
    current<T>(
      read: (
        databasePath: string,
        context: Commands["collectionReadContext"]["output"],
      ) => T | Promise<T>,
      options: Commands["collectionReadContext"]["input"] = {},
    ) {
      return run(async () => {
        let source = await call("collectionReadContext", options);
        for (let attempt = 0; ; attempt++) {
          const result = await read(source.databasePath, source);
          const current = await call("collectionReadContext", options);
          if (
            current.collectionId !== source.collectionId ||
            current.databasePath !== source.databasePath
          )
            throw Error("The open collection changed.");
          if (
            source.revision === current.revision &&
            source.studyTiming?.cutoff === current.studyTiming?.cutoff
          )
            return result;
          if (attempt) throw Error("The collection changed while loading. Try again.");
          source = current;
        }
      });
    },
    async whileSuspended(operation: () => Promise<void>) {
      suspensions++;
      try {
        await Promise.allSettled(active);
        await operation();
      } finally {
        suspensions--;
      }
    },
    async close() {
      suspensions++;
      await Promise.allSettled(active);
    },
  };
}
