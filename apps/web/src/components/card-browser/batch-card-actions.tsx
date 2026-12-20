import { Fragment } from "react";
import { flagOrder, queueActions } from "./card-action-options";
import { CalendarClock, Download, Ellipsis, FileType2, Flag, Trash2 } from "lucide-react";
import { ActionItem } from "@orbit/ui/action-menu";
import { Button } from "@orbit/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@orbit/ui/components/ui/dropdown-menu";
import { CardFlag, flagName } from "./card-flag";
import type { CardBatch } from "./use-card-batch";

interface BatchCardActionsProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Display text indexed by the corresponding key. */
  labels: Record<string, string>;
  /** Starts an export for the current scope. */
  onExport?: () => void;
}

export function BatchCardActions({ batch, labels, onExport }: BatchCardActionsProps) {
  const cardsDisabled = batch.saving || !batch.cardIds?.size;
  const commands = [
    {
      id: "open-schedule",
      label: "Scheduling",
      icon: CalendarClock,
      disabled: cardsDisabled,
      expanded: batch.panel === "schedule",
      run: () => batch.dispatch({ type: "open", panel: "schedule" }),
    },
    ...(onExport
      ? [
          {
            id: "export-selection",
            label: "Export selection",
            icon: Download,
            disabled: batch.saving,
            expanded: false,
            run: onExport,
          },
        ]
      : []),
    {
      id: "open-change-note-type",
      label: "Change note type",
      icon: FileType2,
      disabled: batch.saving,
      expanded: batch.panel === "type",
      run: () => batch.dispatch({ type: "open", panel: "type" }),
    },
    {
      id: "open-delete-notes",
      label: "Delete notes",
      icon: Trash2,
      disabled: batch.saving,
      expanded: batch.panel === "delete",
      run: () => batch.dispatch({ type: "open", panel: "delete" }),
    },
  ];
  return (
    <>
      {/* Native menu commands stay mounted even while the popup is closed. */}
      <div hidden>
        {commands.map(({ id, label, disabled, expanded, run }) => (
          <Button
            key={id}
            id={id}
            data-workspace-command=""
            disabled={disabled}
            aria-expanded={expanded}
            onClick={run}
          >
            {label}
          </Button>
        ))}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          id="batch-more-actions"
          title="More"
          className="batch-secondary-action"
          aria-label="More"
          disabled={batch.saving}
          render={<Button variant="ghost" size="sm" />}
        >
          <Ellipsis />
          <span>More</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-label="More" align="end" className="min-w-52">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={cardsDisabled}>
              <Flag />
              Flag
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent aria-label="Flag">
              {flagOrder.map((flag) => (
                <ActionItem key={flag} onClick={() => void batch.change({ action: "flag", flag })}>
                  <CardFlag index={flag} />
                  {flagName(flag, labels)}
                </ActionItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {queueActions.map((group) => (
            <Fragment key={group[0].action}>
              <DropdownMenuSeparator />
              {group.map(({ action, label }) => (
                <DropdownMenuItem
                  key={action}
                  disabled={cardsDisabled}
                  onClick={() => void batch.change({ action })}
                >
                  {label}
                </DropdownMenuItem>
              ))}
            </Fragment>
          ))}
          <DropdownMenuSeparator />
          {commands.map(({ id, label, icon: Icon, disabled, run }) => (
            <DropdownMenuItem
              key={id}
              disabled={disabled}
              variant={id === "open-delete-notes" ? "destructive" : "default"}
              onClick={run}
            >
              <Icon />
              {label}…
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
