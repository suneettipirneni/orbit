import { type LocalCard } from "@orbit/study-sync/shelf";
import { reviewRows, type Review } from "./study-set-rows";
import { type StudySet } from "./use-study-shelf";
import { File, Paths } from "expo-file-system";
import { getDocumentAsync } from "expo-document-picker";
import { shareAsync } from "expo-sharing";
import {
  cardKey,
  parsePatch,
  patchExtension,
  patchBytes,
  reference,
  writePatch,
} from "@orbit/contracts/study-sets";
import { studyShelfClient as store } from "./collection";

import type { HistoricalChange } from "./history-window";
export type { Review };
export async function resolveReview(set: StudySet) {
  return {
    set,
    rows: reviewRows(set, await store.cards([], set.refs)),
    incoming: false,
    selection: false,
  } satisfies Review;
}
export async function loadHistory() {
  const events: HistoricalChange[] = await store.history();
  const refs = new Map<string, HistoricalChange["ref"]>();
  for (const event of events) refs.set(cardKey(event.ref), event.ref);
  const current = new Map<string, LocalCard>();
  if (refs.size) {
    for (const card of await store.cards([], [...refs.values()])) {
      current.set(cardKey(card.ref), card);
    }
  }
  // Only the history filter needs all memberships at once.
  const sets: StudySet[] = await store.sets(true);
  return {
    sets: sets.slice(1).filter((item) => !item.deletedAt),
    events: events.map((e) => {
      const card = current.get(cardKey(e.ref));
      return { ...e, id: card?.id, title: card?.title, deck: card?.deck.replaceAll("::", " › ") };
    }),
  };
}
export async function pickPatch() {
  const result = await getDocumentAsync({ copyToCacheDirectory: true });
  if (result.canceled) return;
  const asset = result.assets[0],
    file = new File(asset.uri);
  try {
    if (!patchExtension.test(asset.name) || file.size > patchBytes)
      throw Error("Choose an .ankipatch file up to 10 MB.");
    const patch = parsePatch(await file.text());
    const set = { name: asset.name.replace(patchExtension, ""), refs: patch.map(reference) };
    return {
      set,
      rows: reviewRows(set, await store.cards([], set.refs), patch),
      incoming: true,
      selection: false,
    } satisfies Review;
  } finally {
    if (file.exists) file.delete();
  }
}
export async function sharePatch(name: string, selectedCards: LocalCard[], exact: boolean) {
  const stem = (name.trim() || "Selected cards").replace(/[\\/:*?"<>|]/g, "_");
  const file = new File(Paths.cache, stem + ".ankipatch");
  file.write(
    writePatch(
      selectedCards.map((c) => ({ ...c.ref, suspended: c.suspended })),
      exact,
    ),
  );
  try {
    await shareAsync(file.uri);
  } finally {
    if (file.exists) file.delete();
  }
}
