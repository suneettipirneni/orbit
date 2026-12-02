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
import { Ellipsis, Layers2, Pencil, Pause } from "lucide-react";
import type { StudyCard } from "./use-study-queue";

interface Props {
  autoAdvance: boolean;
  toggleAutoAdvance: () => void;
  card: StudyCard;
  answer: boolean;
  busy: boolean;
  edit: () => void;
  end: () => void;
  info: (position: "current" | "previous") => void;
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
        <Layers2 aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-caption text-muted-foreground">Study session</p>
          <h1 title={card.deck}>{card.deck}</h1>
        </div>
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
            className="rounded-full"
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
            paused={answer && card.timer.stopOnAnswer}
            limitSeconds={card.timer.limitSeconds}
          />
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          className="rounded-full"
          aria-label="Edit note"
          title="Edit note (E)"
          onClick={edit}
          disabled={busy}
        >
          <Pencil />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="More"
            disabled={busy}
            render={<Button size="icon-sm" variant="ghost" className="rounded-full" />}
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
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => info("current")}>Current card info</DropdownMenuItem>
            <DropdownMenuItem onClick={() => info("previous")}>Previous card info</DropdownMenuItem>
            <div className="study-end-menu">
              <DropdownMenuItem onClick={end}>End session</DropdownMenuItem>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="study-end-toolbar">
          <Button
            size="sm"
            variant="secondary"
            className="rounded-full px-4"
            onClick={end}
            disabled={busy}
          >
            End session
          </Button>
        </div>
      </div>
    </header>
  );
}
