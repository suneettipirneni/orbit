import { Button } from "@orbit/ui/button";
import { Files, SquareDashedMousePointer } from "lucide-react";

export function SelectionCommands({
  busy,
  invert,
  selectNotes,
}: {
  busy: boolean;
  invert: () => void;
  selectNotes: () => void;
}) {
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
