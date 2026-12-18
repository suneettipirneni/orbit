import type { CoreCollection } from "@orbit/anki-core";

// Rust captures the records behind this particular presentation. Keep
// its watch with the turn, so a second window or a replay between turns
// cannot accidentally change which question we are checking.
export function reviewDependencies(core: CoreCollection, cardId: string) {
  const { watch } = core.invoke<{ watch: unknown }>("OrbitSync", { action: "watchReview", cardId });
  return {
    watch,
    // Replay checks this inside the Rust command. Raw local writes are
    // discovered later, when the owner drains its SQLite change journal.
    affected(keys: string[]) {
      if (!keys.length) return false;
      try {
        return (
          core.invoke<{ affected: boolean }>("OrbitSync", { action: "reviewAffected", watch, keys })
            .affected !== false
        );
      } catch {
        // A missing home deck or an unreadable assignment makes the old
        // answer unsafe. Discard it without failing the already-saved edit.
        return true;
      }
    },
  };
}
