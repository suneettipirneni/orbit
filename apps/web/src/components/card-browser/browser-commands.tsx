import { Button } from "@orbit/ui/button";

import type { CardBrowserProps, BrowserResults } from "./use-browser-results";
import type { BrowserSelectionControls } from "./use-browser-selection";

// Electron menu commands target these IDs even when the toolbar is hidden.
export function BrowserCommands({
  results,
  selection,
  options,
}: {
  results: BrowserResults;
  selection: BrowserSelectionControls;
  options: CardBrowserProps;
}) {
  const { editing, searchesOpen } = options;
  const { batch, search, changeSearch, result } = results;
  const { browserBlocked, openCardInfo, selectAllMatches } = selection;
  const disabled = batch.saving || !!batch.panel || editing || searchesOpen;
  return (
    <div hidden>
      {batch.ids.size === 1 && (
        <Button
          data-workspace-command="browser-card-info"
          disabled={browserBlocked}
          onClick={() => openCardInfo([...batch.ids][0])}
        >
          Selected card info
        </Button>
      )}
      <Button
        id="browser-toggle-mode"
        data-workspace-command=""
        disabled={disabled}
        onClick={() =>
          changeSearch({
            ...search,
            page: 0,
            mode: search.mode === "cards" ? "notes" : "cards",
          })
        }
      >
        Switch Cards / Notes
      </Button>
      <Button
        id="select-search-matches"
        data-workspace-command=""
        disabled={!result?.total || disabled}
        onClick={() => selectAllMatches()}
      >
        Select all search results
      </Button>
      <Button
        id="browser-invert-selection"
        data-workspace-command=""
        disabled={!result?.total || disabled}
        onClick={() => selectAllMatches(true)}
      >
        Invert browser selection
      </Button>
    </div>
  );
}
