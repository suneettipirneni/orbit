import { compileChangeFilter } from "@orbit/contracts/change-query";
import type { CoreCollection } from "@orbit/anki-core";
import type { CardChange, ChangeFilter } from "@orbit/contracts";
import { findIds } from "./browser/search.ts";

type Match = (row: CardChange, label: string, steps: number, id?: number) => boolean;

// Compile once per comparison, before counting or paging. Card predicates use
// current Anki search results. Recorded values also work for unavailable cards.
export function changeFilter(core: CoreCollection, tree: ChangeFilter): Match {
  return compileChangeFilter<number>(
    tree,
    (query) => new Set(findIds(core, { mode: "cards", scope: "all", query })),
  );
}
