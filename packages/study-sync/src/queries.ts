import { defineQueryGroup, defineTable } from "@orbit/sync-client";
import { topics, type TableName } from "./topics.generated.ts";

// Only computed reports need extra inputs. A simple table query already
// observes its own table. Keep native scheduler rules in one place: a row
// in cards cannot tell us how many reviews a parent deck still permits.
export const collection = defineQueryGroup({
  topic: "collection",
  order: "parallel",
  observes: [
    "cards",
    "notes",
    "decks",
    "deck_config",
    "revlog",
    "config",
    "notetypes",
    "fields",
    "templates",
    "tags",
  ] satisfies TableName[],
});

// Private history backs today's unsuspensions. A whole-profile signal
// covers replacement, older desktop windows and clock-based refreshes.
const shelfInputs = ["orbit_sets", "orbit_set_cards", "cards", "notes"] satisfies TableName[];
const observes = [collection.topic, "timeline", ...shelfInputs];
export const studySets = defineQueryGroup({ topic: topics.orbit_sets, observes });

// Persisted sets use opaque IDs. Local-only sets have unique names.
// Keep the native order, including the temporary list at the very top.
export function studyShelf<R extends { id?: string; name: string }>(read: () => Promise<R[]>) {
  return defineTable({
    name: topics.orbit_sets,
    primaryKey: "key",
    // Today's list resolves note + template references and checks suspension.
    // A due-date change alone cannot alter those memberships.
    observes: observes.map((table) =>
      table === "cards" ? { table, columns: ["id", "nid", "ord", "queue"] } : table,
    ),
    refreshWhenInactive: false,
    async read() {
      return (await read()).map((item, position) => ({
        key: item.id ? "id:" + item.id : "local:" + item.name,
        position,
        item,
      }));
    },
  }).orderBy("position");
}
