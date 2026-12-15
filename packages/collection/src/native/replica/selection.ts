// An APKG carries a whole note, all of its sibling cards and their
// history. A danger on one sibling rules out the whole note. We never
// copy a different schedule onto a matched card or guess which of two
// independently edited field values should win.
//
//   second note -> unique GUID -> unambiguous cards -> export candidate
//                          |             |
//                  same text?       reused history ID?
//                          +--> hold for manual comparison

import type { Collection } from "./collection.ts";
import { compareHistory } from "./history.ts";

function checkCards(source: Collection, other: Collection) {
  const uncertain = new Set<string>();
  for (const card of source.byCard.values()) {
    const { note, reference } = card;
    const peer = other.notes.get(note.guid);
    // Template positions only have meaning within a known layout.
    // If either GUID occurs twice or the model changed, even the
    // matching review timestamps don't establish card identity.
    if (
      !source.notes.get(note.guid) ||
      peer === null ||
      (peer && peer.model !== note.model) ||
      !source.cards.get(reference) ||
      other.cards.get(reference) === null
    ) {
      source.cards.markUncertain(reference);
      uncertain.add(note.id);
    }
  }
  return uncertain;
}

export function compareStudy(first: Collection, second: Collection, only?: readonly number[]) {
  checkCards(first, second);
  const uncertain = checkCards(second, first);
  const { reviews, collisions } = compareHistory(first, second);
  const ids: number[] = [];
  // Apply a user's filter *after* checking both complete libraries.
  // Removing a sibling from the comparison could hide a duplicate
  // identity or timestamp. Every requested ID must pass on this run.
  const wanted = only && new Set(only);
  if (wanted && (!wanted.size || wanted.size !== only?.length))
    throw Error("Select one or more distinct note IDs.");
  const eligible = { notes: 0, cards: 0, reviews: 0 };
  const selected = { notes: 0, cards: 0, reviews: 0 };
  const excluded = { sameFields: 0, historyCollision: 0, uncertainCards: 0, unsupportedId: 0 };
  for (const note of second.byNote.values()) {
    if (!second.notes.get(note.guid) || first.notes.get(note.guid) !== undefined) continue;
    const id = Number(note.id);
    if (first.fieldValues.has(note.fields)) excluded.sameFields++;
    else if (!note.cards || uncertain.has(note.id)) excluded.uncertainCards++;
    else if (collisions.has(note.id)) excluded.historyCollision++;
    else if (!Number.isSafeInteger(id) || id <= 0) excluded.unsupportedId++;
    else {
      eligible.notes++;
      eligible.cards += note.cards;
      eligible.reviews += note.reviews;
      if (wanted && !wanted.delete(id)) continue;
      ids.push(id);
      selected.notes++;
      selected.cards += note.cards;
      selected.reviews += note.reviews;
    }
  }
  if (wanted?.size) throw Error("Select only eligible note IDs from the second library.");
  const summary = {
    noteTypes: first.noteTypes.compare(second.noteTypes, (a, b) => a === b),
    presets: first.presets.compare(second.presets, (a, b) => a === b),
    notes: first.notes.compare(second.notes, (a, b) => a.content === b.content),
    cards: first.cards.compare(second.cards, (a, b) => a.state === b.state),
    decks: first.decks.compare(second.decks, (a, b) => a === b),
    reviews,
    eligible,
    selected,
    excluded,
  };
  return { summary, ids };
}
