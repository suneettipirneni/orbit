import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSyncClient, useSyncStatus } from "@orbit/react-hooks";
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

export function useStudyShelf() {
  const client = useSyncClient();
  const [items, show] = useState<StudySet[]>();
  const visible = !!items;
  const revision = useSyncStatus((state) => (visible ? state.revision : undefined));
  const request = useRef(0);
  const loaded = useRef<number | undefined>(undefined);
  const refresh = useCallback(async () => {
    const current = ++request.current;
    const version = client.getSnapshot().revision;
    const raw = await db.studySets(false);
    if (current === request.current) {
      loaded.current = version;
      show(JSON.parse(raw));
    }
  }, [client]);
  // Keep the user's preview and checked cards stable while updating the list.
  useEffect(() => {
    if (visible && revision !== loaded.current) void refresh().catch(report);
  }, [visible, revision, refresh]);
  const shelf = useMemo(() => items?.filter((item) => !item.deletedAt), [items]);
  const deleted = useMemo(() => items?.filter((item) => item.deletedAt), [items]);
  return {
    shelf,
    deleted,
    refresh,
    closeShelf() {
      ++request.current;
      show(undefined);
    },
    async restore(id: string, deletedAt: number) {
      const before = request.current;
      await client.mutate(() => db.restoreSet(id, deletedAt), undefined, {
        affects: ["studySets"],
      });
      if (before === request.current) await refresh();
    },
    async update(title: string, refs: CardRef[], remove: boolean, expected?: string) {
      await client.mutate(
        () => db.updateSet(title.trim(), JSON.stringify(refs), remove, expected ?? null),
        undefined,
        { affects: ["studySets"] },
      );
    },
  };
}
