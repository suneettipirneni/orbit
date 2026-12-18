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
  localMembership(name: string): Promise<string>;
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
