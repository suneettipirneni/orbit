import { RowShortcut } from "./row-shortcut";
import { Fragment } from "react";
import { CalendarClock, Flag } from "lucide-react";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@orbit/ui/components/ui/context-menu";
import { CardFlag, flagName } from "./card-flag";
import type { CardBatch } from "./use-card-batch";
import { flagOrder, queueActions } from "./card-action-options";

interface RowSchedulingMenuProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Display text indexed by the corresponding key. */
  labels: Record<string, string>;
}

export function RowSchedulingMenu({ batch, labels }: RowSchedulingMenuProps) {
  const disabled = !batch.cardIds?.size || batch.saving;
  return (
    <>
      <ContextMenuSub>
        <ContextMenuSubTrigger disabled={disabled}>
          <Flag /> Flag
        </ContextMenuSubTrigger>
        <ContextMenuSubContent aria-label="Flag">
          {flagOrder.map((flag) => (
            <ContextMenuItem key={flag} onClick={() => void batch.change({ action: "flag", flag })}>
              <CardFlag index={flag} />
              {flagName(flag, labels)}
              {flag !== 0 && <RowShortcut command={`browser-toggle-flag-${flag}`} />}
            </ContextMenuItem>
          ))}
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSub>
        <ContextMenuSubTrigger disabled={disabled}>
          <CalendarClock /> Scheduling
        </ContextMenuSubTrigger>
        <ContextMenuSubContent aria-label="Scheduling">
          <ContextMenuItem onClick={() => batch.dispatch({ type: "open", panel: "schedule" })}>
            Change scheduling… <RowShortcut command="open-schedule" />
          </ContextMenuItem>
          {queueActions.map((group) => (
            <Fragment key={group[0].action}>
              <ContextMenuSeparator />
              {group.map(({ action, label }) => (
                <ContextMenuItem key={action} onClick={() => void batch.change({ action })}>
                  {label}
                  {(action === "suspend" || action === "bury") && (
                    <RowShortcut command={`browser-toggle-${action}`} />
                  )}
                </ContextMenuItem>
              ))}
            </Fragment>
          ))}
        </ContextMenuSubContent>
      </ContextMenuSub>
    </>
  );
}
