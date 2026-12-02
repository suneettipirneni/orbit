import type { CoreCollection } from "@orbit/anki-core";
import type { Commands, FilteredDraft, FilterTerm } from "@orbit/contracts";
import { filteredDeckConfig, filteredDeckRevision } from "../../filtered-sample-config.ts";
import { config } from "../config.ts";

const orders = [
  "OLDEST_REVIEWED_FIRST",
  "RANDOM",
  "INTERVALS_ASCENDING",
  "INTERVALS_DESCENDING",
  "LAPSES",
  "ADDED",
  "DUE",
  "REVERSE_ADDED",
  "RETRIEVABILITY_ASCENDING",
  "RETRIEVABILITY_DESCENDING",
  "RELATIVE_OVERDUENESS",
];
interface Filter {
  name: string;
  allowEmpty: boolean;
  config: {
    searchTerms: (Omit<FilterTerm, "order"> & { order: string })[];
    previewAgainSecs: number;
    previewHardSecs: number;
    previewGoodSecs: number;
    reschedule: boolean;
  };
}
export function filteredCommands(core: CoreCollection) {
  const requireFiltered = (did: number) => {
    if (!core.invoke<{ filtered?: object }>("GetDeck", { did }).filtered)
      throw Error("Select an existing filtered deck.");
  };
  return {
    filteredOptions({ deckId }: { deckId: number }) {
      if (deckId) requireFiltered(deckId);
      const deck = core.invoke<Filter>("GetOrCreateFilteredDeck", { did: deckId });
      const labels = core
        .invoke<{ vals: string[] }>("FilteredDeckOrderLabels")
        .vals.map((label, id) => ({ id, label }))
        .filter(({ id }) => !([8, 9].includes(id) && !config(core, "fsrs", false)));
      const terms = deck.config.searchTerms.map((t) => {
        const id = orders.indexOf(t.order);
        return { ...t, order: labels.some((l) => l.id === id) ? id : 1 };
      });
      return {
        orders: labels,
        second: terms[1] ?? { search: "", limit: 20, order: 1 },
        draft: {
          deckId,
          name: deck.name,
          revision: deckId ? filteredDeckRevision(core, deckId) : "",
          allowEmpty: deck.allowEmpty,
          terms: deckId ? terms : terms.slice(0, 1),
          reschedule: deck.config.reschedule,
          again: deck.config.previewAgainSecs,
          hard: deck.config.previewHardSecs,
          good: deck.config.previewGoodSecs,
        },
      };
    },
    buildFilter(input: FilteredDraft) {
      return {
        id: Number(
          core.invoke<{ id: string }>("AddOrUpdateFilteredDeck", filteredDeckConfig(core, input))
            .id,
        ),
      };
    },
    manageFilter({ deckId, action }: Commands["manageFilter"]["input"]) {
      requireFiltered(deckId);
      core.invoke(action === "empty" ? "EmptyFilteredDeck" : "RebuildFilteredDeck", {
        did: deckId,
      });
      return null;
    },
  };
}
