import { useBrowserToggleKeys } from "./use-browser-toggle-keys";
import { Button } from "@orbit/ui/button";
import type { CardBatch } from "./use-card-batch";

interface BrowserToggleCommandsProps {
  /** Group of records to process together. */
  batch: CardBatch;
  /** Value in effect when this snapshot was taken. */
  current?: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}

export function BrowserToggleCommands({ batch, current, disabled }: BrowserToggleCommandsProps) {
  useBrowserToggleKeys();
  const actions = [
    { id: "browser-toggle-suspend", label: "Toggle suspension", action: "suspend" as const },
    { id: "browser-toggle-bury", label: "Toggle bury", action: "bury" as const },
    ...Array.from({ length: 7 }, (_, index) => ({
      id: `browser-toggle-flag-${index + 1}`,
      label: `Toggle flag ${index + 1}`,
      action: "flag" as const,
      flag: index + 1,
    })),
  ];
  return (
    <div hidden>
      {actions.map(({ id, label, ...action }) => (
        <Button
          key={id}
          id={id}
          data-workspace-command=""
          disabled={disabled || batch.saving || (!current && !batch.ids.size)}
          action={() => batch.toggle(action, current)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}
