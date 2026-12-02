import type { MoveDestination } from "@orbit/contracts";
import { regularDecks } from "./regular-decks.ts";
import { withReadOnlyCollection } from "./read-only-collection.ts";

export function readMoveDestinations(path: string): MoveDestination[] {
  return withReadOnlyCollection(path, (db) => {
    const counts = new Map<number, number>();
    for (const row of db.prepare("SELECT did, count(*) AS total FROM cards GROUP BY did").iterate())
      counts.set(Number(row.did), Number(row.total));
    return regularDecks(db).map(({ id, name }) => ({ id, path: name, count: counts.get(id) ?? 0 }));
  });
}
