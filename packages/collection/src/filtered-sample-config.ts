import { config } from "./native/config.ts";
import { deckInfo } from "./native/decks/branches.ts";
import { availableDeckName } from "./deck-name.ts";
import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";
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

export function requireFilteredDeck(core: CoreCollection, id: number) {
  if (!deckInfo(core, id).filtered) throw Error("Select an existing filtered deck.");
}

// The editor, preview snapshot and live build must agree on which orders
// Anki supports. Retrievability sorts require FSRS.
export function filteredDeckOrders(core: CoreCollection) {
  const fsrs = config(core, "fsrs", false);
  return core
    .invoke<{ vals: string[] }>("FilteredDeckOrderLabels")
    .vals.map((label, id) => ({ id, label }))
    .filter(({ id }) => fsrs || (id !== 8 && id !== 9));
}

export function filteredDeckConfig(core: CoreCollection, draft: FilteredDraft) {
  const did = draft.deckId;
  if (did) {
    requireFilteredDeck(core, did);
    if (filteredDeckRevision(core, did) !== draft.revision)
      throw Error("The filter changed in another window. Reopen it before building.");
  }
  const name = availableDeckName(core, draft.name, did);
  const orders = filteredDeckOrders(core);
  if (draft.terms.some(({ order }) => !orders.some(({ id }) => id === order)))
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
