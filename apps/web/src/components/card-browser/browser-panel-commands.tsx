import { Button } from "@orbit/ui/button";
import type { CardBatch } from "./use-card-batch";

const schedules = [
  ["reposition", "Reposition new cards"],
  ["reset", "Reset cards to new"],
  ["grade", "Grade cards now"],
] as const;

/** Persistent command targets let native menus and keyboard input share panel entry points. */
export function BrowserPanelCommands({ batch, disabled }: { batch: CardBatch; disabled: boolean }) {
  const blocked = disabled || batch.saving || !!batch.panel;
  return (
    <div hidden>
      {schedules.map(([action, label]) => (
        <Button
          key={action}
          id={`open-schedule-${action}`}
          data-workspace-command=""
          disabled={blocked || !batch.cardIds?.size}
          onClick={() =>
            batch.dispatch({ type: "open", panel: "schedule", scheduleAction: action })
          }
        >
          {label}
        </Button>
      ))}
      <Button
        id="open-remove-tags"
        data-workspace-command=""
        disabled={blocked || !batch.ids.size}
        onClick={() => batch.dispatch({ type: "open", panel: "tags", tagMode: "remove" })}
      >
        Remove selected tags
      </Button>
    </div>
  );
}
