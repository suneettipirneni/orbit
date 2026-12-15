import { useEffect } from "react";
import { useLazyQuery, useSyncClient } from "@orbit/sync-client/react";
import { studySets } from "@orbit/study-sync";
import type { CardRef } from "@orbit/contracts/study-sets";
import { db, report } from "./collection";

export type StudySet = {
  id?: string;
  deletedAt?: number;
  count?: number;
  name: string;
  refs: CardRef[];
};

// Only linked rows have IDs. The local shelf and today's temporary list
// already contain their members when read from the collection.
export async function withMembers(row: StudySet): Promise<StudySet> {
  return row.id ? JSON.parse(await db.studySet(row.id)) : row;
}

// Counting available cards can scan the whole shelf. During catch-up
// leave the collection free for grades until the user opens it again.
const shelfQuery = studySets.queryOptions<StudySet[]>({
  key: ["shelf"],
  refreshWhenInactive: false,
  load: async () => JSON.parse(await db.studySets(false)),
});

export function useStudyShelf() {
  const client = useSyncClient();
  const { data: items, open: refresh, close: closeShelf, error } = useLazyQuery(shelfQuery);
  // Cold failures reach the opening action. Background errors leave the
  // current shelf and any in-progress selection available for retry.
  const visible = items !== undefined;
  useEffect(() => {
    if (visible && error !== undefined) report(error);
  }, [visible, error]);
  return {
    shelf: items?.filter((item) => !item.deletedAt),
    deleted: items?.filter((item) => item.deletedAt),
    refresh,
    closeShelf,
    async restore(id: string, deletedAt: number) {
      await client.mutate(
        () => db.restoreSet(id, deletedAt),
        undefined,
        studySets.mutationOptions(),
      );
    },
    async update(title: string, refs: CardRef[], remove: boolean, expected?: string) {
      await client.mutate(
        () => db.updateSet(title.trim(), JSON.stringify(refs), remove, expected ?? null),
        undefined,
        studySets.mutationOptions(),
      );
    },
  };
}
