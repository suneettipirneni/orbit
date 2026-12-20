import { Button } from "@orbit/ui/button";
import { Files, SquareDashedMousePointer } from "lucide-react";

interface SelectionCommandsProps {
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Reverses the current selection. */
  invert: () => void;
  /** Selects the notes to use. */
  selectNotes: () => void;
}

export function SelectionCommands({ busy, invert, selectNotes }: SelectionCommandsProps) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        data-workspace-command=""
        id="browser-select-notes"
        aria-label="Select notes"
        title="Show and select all rows belonging to these notes"
        disabled={busy}
        onClick={selectNotes}
      >
        <Files />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Invert selection"
        title="Invert selection across all matching rows"
        disabled={busy}
        onClick={invert}
      >
        <SquareDashedMousePointer />
      </Button>
    </>
  );
}
