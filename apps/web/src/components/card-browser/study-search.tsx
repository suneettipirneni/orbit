import { searchOptionsTrigger } from "./search-options";
import { useState } from "react";
import type { CardScope, SavedSearch } from "@orbit/contracts";
import { Dialog, DialogContent, DialogTitle, DialogHeader } from "@orbit/ui/components/ui/dialog";
import { FilteredDeckForm, type FilterSeed } from "../filtered-deck/builder";
import { scopedSearch } from "./filters/expression";
import { useStudySearchShortcut } from "./use-study-search-shortcut";

interface Props {
  /** Display name of the study set. */
  setTitle?: string;
  /** Unsaved changes being edited. */
  draft: string;
  /** Restricts which records the operation can affect. */
  scope: CardScope;
  /** Saved searches available in the current scope. */
  searches: SavedSearch[];
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Reports the identifier of the completed deck. */
  built: (id: number) => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}

export function StudySearch({ setTitle, draft, scope, searches, refresh, built, disabled }: Props) {
  const [seed, setSeed] = useState<FilterSeed>();
  const [building, setBuilding] = useState(false);
  function open(term: 0 | 1) {
    if (!disabled && !seed) setSeed({ setTitle, search: scopedSearch(draft, scope), term });
  }
  function close() {
    if (!building) setSeed(undefined);
  }
  useStudySearchShortcut(open);
  return (
    <>
      {seed && (
        <Dialog
          open
          onOpenChange={(next) => {
            if (!next) close();
          }}
        >
          <DialogContent
            className="filter-builder max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[min(920px,calc(100vw-2rem))]"
            finalFocus={searchOptionsTrigger}
            showCloseButton={!building}
          >
            <DialogHeader>
              <DialogTitle>Create filtered deck</DialogTitle>
            </DialogHeader>
            <FilteredDeckForm
              deckId={0}
              seed={seed}
              searches={searches}
              refresh={refresh}
              close={close}
              built={built}
              building={setBuilding}
            />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
