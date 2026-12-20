import type { StudyHost } from "./collection.ts";
import { cardKey, reference, type CardRef } from "@orbit/contracts/study-sets";

export type StudySet = {
  id?: string;
  deletedAt?: number;
  count?: number;
  name: string;
  refs: CardRef[];
};

export interface StudySetOwner {
  // null denotes a paired profile. An absent local row is represented by {}.
  /** Reads the local membership for a study set. */
  localMembership(name: string): Promise<string>;
  /** Updates which records belong to a study set. */
  editMembership(request: string): Promise<void>;
}

export async function updateMembership(
  owner: StudySetOwner,
  title: string,
  refs: CardRef[],
  remove: boolean,
  id?: string,
) {
  const name = title.trim();
  if (!name || name.length > 180 || name === "Unsuspended today")
    throw Error("Choose a different name for this set.");
  const members = new Map(refs.map((card) => [cardKey(card), reference(card)]));
  const local: { before?: CardRef[] } | null = id
    ? null
    : JSON.parse(await owner.localMembership(name));
  if (local) {
    // The file has no operation log. Compare its previous ordered contents
    // at commit so a stale read cannot erase another local edit.
    const { before } = local;
    if (!before && (remove || !members.size)) return;
    const after = new Map(before?.map((card) => [cardKey(card), card]));
    for (const [key, card] of members) {
      if (remove) after.delete(key);
      else after.set(key, card);
    }
    const next = remove && !members.size ? undefined : Array.from(after.values());
    await owner.editMembership(JSON.stringify({ op: "replace", name, before, refs: next }));
    return;
  }
  // Paired sets use deltas. An incoming addition can land while the sheet
  // is open and must survive an unrelated removal.
  if (!id && (remove || !members.size)) throw Error("This set no longer exists.");
  const op = !id ? "create" : !remove ? "add" : members.size ? "remove" : "delete";
  await owner.editMembership(JSON.stringify({ op, name, id, refs: Array.from(members.values()) }));
}

export type LocalCard = {
  id: string;
  ref: CardRef;
  deck: string;
  title: string;
  suspended: boolean;
};
export type HistoryEvent = {
  ref: CardRef;
  field: string;
  before: string;
  after: string;
  time: number;
  source: string;
};

// A portable reference can resolve to several local rows after an import.
// Preserve ambiguity separately from a missing card on both hosts.
export function matchStudyCards<T>(refs: CardRef[], cards: T[], ref: (card: T) => CardRef) {
  const found = new Map<string, T | null>();
  for (const card of cards) {
    const key = cardKey(ref(card));
    found.set(key, found.has(key) ? null : card);
  }
  return refs.map((item) => found.get(cardKey(item)));
}

export function createShelf(host: Pick<StudyHost, "study">) {
  const request = (action: string, input: object = {}) =>
    host.study(JSON.stringify({ action, ...input }));
  const read = async <T>(action: string, input: object = {}): Promise<T> =>
    JSON.parse(await request(action, input));
  const owner: StudySetOwner = {
    localMembership: (name) => request("localMembership", { name }),
    async editMembership(edit) {
      await request("editMembership", { edit: JSON.parse(edit) });
    },
  };
  return {
    ...owner,
    sets: (refs: boolean) => read<StudySet[]>("studySets", { refs }),
    set: (id: string) => read<StudySet>("studySet", { id }),
    cards: (ids: string[], refs: CardRef[]) =>
      read<LocalCard[]>("studyCards", refs.length ? { refs } : { ids }),
    history: () => read<HistoryEvent[]>("history"),
    async clearHistory() {
      await request("clearHistory");
    },
    async restoreSet(id: string, deletedAt: number) {
      await request("restoreSet", { id, deletedAt });
    },
    change: (changes: { card: LocalCard; suspend: boolean }[], incoming: boolean) =>
      read<number>("changeStudyCards", { changes, incoming }),
    async undo(step: number) {
      await request("undoStudyChanges", { step });
    },
  };
}
