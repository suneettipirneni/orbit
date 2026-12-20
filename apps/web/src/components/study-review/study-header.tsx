import { ReviewTimer } from "./review-timer";
import { Button } from "@orbit/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@orbit/ui/components/ui/dropdown-menu";
import { ReviewDeckMark } from "../deck-library/deck-mark";
import { Ellipsis, Pencil, Pause } from "lucide-react";
import type { StudyCard } from "./use-study-queue";

interface Props {
  /** Whether timed review actions are enabled. */
  autoAdvance: boolean;
  /** Toggles the auto advance setting. */
  toggleAutoAdvance: () => void;
  /** Card being displayed or edited. */
  card: StudyCard;
  /** Whether the answer is visible. */
  answer: boolean;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Opens the selected item for editing. */
  edit?: () => void;
  /** Ends the active session. */
  end: () => void;
  /** Opens details for the current or previous card. */
  info?: (position: "current" | "previous") => void;
}
export function StudyHeader({
  card,
  answer,
  busy,
  edit,
  end,
  info,
  autoAdvance,
  toggleAutoAdvance,
}: Props) {
  return (
    <header className="study-review-header">
      <div className="study-deck">
        <ReviewDeckMark name={card.deck} />
        <h1 title={card.deck}>{card.deck.replaceAll("::", " / ")}</h1>
      </div>
      {card.showCounts && (
        <ul className="study-counts" aria-label="Study queue">
          {["New", "Learning", "Review"].map((label, index) => (
            <li key={label} data-queue={label.toLowerCase()}>
              <span className="study-count-dot" aria-hidden="true" />
              <strong>{card.counts[index]}</strong>
              <span>{label}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="study-tools">
        {autoAdvance && (
          <Button
            size="sm"
            variant="secondary"

            aria-label="Auto advance on"
            title="Stop auto advance (Shift+A)"
            onClick={toggleAutoAdvance}
          >
            <Pause aria-hidden="true" /> Auto
          </Button>
        )}
        {card.timer.enabled && (
          <ReviewTimer
            elapsedMs={card.elapsedMs}
            paused={!!card.change || (answer && card.timer.stopOnAnswer)}
            limitSeconds={card.timer.limitSeconds}
          />
        )}
        {edit && (
          <Button
            size="icon-sm"
            variant="ghost"

            aria-label="Edit note"
            title="Edit note (E)"
            onClick={edit}
            disabled={busy}
          >
            <Pencil />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="More"
            disabled={busy}
            render={<Button size="icon-sm" variant="ghost" />}
          >
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" aria-label="More">
            <DropdownMenuCheckboxItem
              closeOnClick
              checked={autoAdvance}
              onCheckedChange={toggleAutoAdvance}
            >
              Auto advance
            </DropdownMenuCheckboxItem>
            {info && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => info("current")}>
                  Current card info
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => info("previous")}>
                  Previous card info
                </DropdownMenuItem>
              </>
            )}
            <div className="study-end-menu">
              <DropdownMenuItem onClick={end}>End session</DropdownMenuItem>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="study-end-toolbar">
          <Button size="sm" variant="outline" onClick={end} disabled={busy}>
            End session
          </Button>
        </div>
      </div>
    </header>
  );
}
