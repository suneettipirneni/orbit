import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki-core";
import type { FilteredDraft } from "@orbit/contracts";

// The filter editor hashes Anki's serialized FilteredDeckForUpdate message.
// DeckId is protobuf field 1, an unsigned varint for every valid deck ID.
export function filteredDeckRevision(core: CoreCollection, deckId: number) {
  const request = [8];
  let value = BigInt(deckId);
  while (value >= 128n) {
    request.push(Number(value & 127n) | 128);
    value >>= 7n;
  }
  request.push(Number(value));
  return createHash("sha256")
    .update(core.invokeRaw("GetOrCreateFilteredDeck", Buffer.from(request)))
    .digest("hex");
}

export function filteredDeckConfig(core: CoreCollection, draft: FilteredDraft) {
  const did = draft.deckId;
  if (did) {
    const deck = core.invoke<{ filtered?: object }>("GetDeck", { did });
    if (!deck.filtered) throw Error("Select an existing filtered deck.");
    if (filteredDeckRevision(core, did) !== draft.revision)
      throw Error("The filter changed in another window. Reopen it before building.");
  }
  const name = draft.name.trim();
  if (!name || [...name].length > 256 || name.split("::").some((part) => !part.trim()))
    throw Error("Enter a valid deck name.");
  try {
    const existing = core.invoke<{ did: string }>("GetDeckIdByName", { val: name });
    if (Number(existing.did) !== did) throw Error("A deck with that name already exists.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ANKI_NOT_FOUND_ERROR") throw error;
  }
  const fsrs =
    core.query("SELECT CAST(val AS TEXT) FROM config WHERE key='fsrs'")[0]?.[0] === "true";
  const { vals } = core.invoke<{ vals: string[] }>("FilteredDeckOrderLabels");
  if (
    draft.terms.some(
      ({ order }) => !Object.hasOwn(vals, order) || (!fsrs && (order === 8 || order === 9)),
    )
  )
    throw Error("Choose an available sort order.");
  const source = core.invoke<{ config: object }>("GetOrCreateFilteredDeck", { did });
  return {
    ...source,
    name,
    allowEmpty: draft.allowEmpty,
    config: {
      ...source.config,
      searchTerms: draft.terms,
      delays: [],
      reschedule: draft.reschedule,
      previewAgainSecs: draft.again,
      previewHardSecs: draft.hard,
      previewGoodSecs: draft.good,
    },
  };
}
