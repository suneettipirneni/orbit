import type { ConflictInbox } from "@orbit/sync-client";
import type { ConflictEntry, ConflictPage } from "@orbit/contracts/study-conflicts";

// An old bridge may silently ignore the card filter. Never present an
// unrelated alternative for restoration on the current card. Only the
// study application knows what a valid card ID or review looks like.
export async function inspectStudyConflicts(
  inbox: ConflictInbox,
  before: number | null,
  cardId?: string,
): Promise<ConflictPage> {
  if (cardId !== undefined && !/^[1-9]\d*$/.test(cardId)) throw Error("Invalid review card.");
  const page = await inbox.inspect(before, cardId);
  const entries = page.entries.map((entry) => {
    if (!("kind" in entry)) throw Error("Missing study conflict details.");
    const study = entry as ConflictEntry;
    if (cardId !== undefined && (study.kind !== "review" || study.subject !== cardId))
      throw Error("This collection could not isolate the card’s saved answers.");
    return study;
  });
  return { ...page, entries };
}
