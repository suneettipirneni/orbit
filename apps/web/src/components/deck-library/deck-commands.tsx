import { Button } from "@orbit/ui/button";
import {
  ChartNoAxesColumnIncreasing,
  Palette,
  PanelsTopLeft,
  ChevronRight,
  Settings2,
  FolderTree,
  Trash2,
  ListFilter,
  SlidersHorizontal,
} from "lucide-react";

interface Props {
  /** Opens the customization controls. */
  customize: (trigger: HTMLElement) => void;
  /** Opens the settings for this selection. */
  options?: () => void;
  /** Opens the matching cards in the browser. */
  browse?: () => void;
  /** Opens daily study limits for the deck. */
  dailyLimits?: () => void;
  /** Opens custom study for the selected deck. */
  customStudy?: () => void;
  /** Opens deck organization controls. */
  organize: () => void;
  /** Removes the current item. */
  remove: () => void;
  /** Opens the statistics view. */
  statistics: () => void;
}

export function DeckCommands({
  customize,
  options,
  browse,
  customStudy,
  dailyLimits,
  organize,
  remove,
  statistics,
}: Props) {
  return (
    <div className="deck-links">
      {browse && (
        <Button variant="ghost" onClick={browse}>
          <PanelsTopLeft />
          Browse cards
          <ChevronRight />
        </Button>
      )}
      <Button
        variant="ghost"
        aria-haspopup="dialog"
        onClick={(event) => customize(event.currentTarget)}
      >
        <Palette /> Customize deck <ChevronRight />
      </Button>
      {options && (
        <Button
          variant="ghost"
          id="open-deck-options"
          data-workspace-command=""
          aria-haspopup="dialog"
          onClick={options}
        >
          <Settings2 />
          Deck options
          <ChevronRight />
        </Button>
      )}
      {dailyLimits && (
        <Button
          variant="ghost"
          id="open-daily-limits"
          data-workspace-command=""
          aria-expanded={false}
          onClick={dailyLimits}
        >
          <SlidersHorizontal /> Daily limits <ChevronRight />
        </Button>
      )}
      {customStudy && (
        <Button
          variant="ghost"
          id="open-custom-study"
          data-workspace-command=""
          aria-expanded={false}
          onClick={customStudy}
        >
          <ListFilter />
          Custom study
          <ChevronRight />
        </Button>
      )}
      <Button variant="ghost" onClick={statistics}>
        <ChartNoAxesColumnIncreasing />
        View statistics
        <ChevronRight />
      </Button>
      <div className="deck-management">
        <Button
          variant="ghost"
          size="sm"
          id="open-organize-deck"
          data-workspace-command=""
          aria-expanded={false}
          onClick={organize}
        >
          <FolderTree />
          Organize deck
        </Button>
        <Button
          size="sm"
          variant="ghost"
          id="open-delete-deck"
          data-workspace-command=""
          onClick={remove}
        >
          <Trash2 /> Delete deck
        </Button>
      </div>
    </div>
  );
}
