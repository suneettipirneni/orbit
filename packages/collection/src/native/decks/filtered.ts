import type { CoreCollection } from "@orbit/anki.js";
import type { Commands, FilteredDraft, FilterTerm } from "@orbit/contracts";
import {
  filteredDeckConfig,
  filteredDeckRevision,
  filteredDeckOrders,
  requireFilteredDeck,
} from "../../filtered-sample-config.ts";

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
  /** Name identifying this filter. */
  name: string;
  /** Permit an empty result when building the deck. */
  allowEmpty: boolean;
  /** Configuration supplied by the collection. */
  config: {
    searchTerms: (Omit<FilterTerm, "order"> & { order: string })[];
    previewAgainSecs: number;
    previewHardSecs: number;
    previewGoodSecs: number;
    reschedule: boolean;
  };
}
export function filteredCommands(core: CoreCollection) {
  return {
    filteredOptions({ deckId }: { deckId: number }) {
      if (deckId) requireFilteredDeck(core, deckId);
      const deck = core.invoke<Filter>("GetOrCreateFilteredDeck", { did: deckId });
      const labels = filteredDeckOrders(core);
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
      requireFilteredDeck(core, deckId);
      core.invoke(action === "empty" ? "EmptyFilteredDeck" : "RebuildFilteredDeck", {
        did: deckId,
      });
      return null;
    },
  };
}
