// Shared defaults for Orbit's existing hosts. Keep application vocabulary
// here so the cache, command scheduler, and React hooks stay generic.
import { topics } from "./topics.generated.ts";
import { defineQueryGroup } from "@orbit/sync-client";

export const collection = defineQueryGroup({ topic: "collection", order: "parallel" });
export const reviewProgress = defineQueryGroup({ topic: "review-progress" });
// The shelf includes today's unsuspended cards. A card change from another
// device can affect it even when no named membership changed.
export const studySets = defineQueryGroup({
  topic: topics.orbit_sets,
  observes: [collection.topic],
});
