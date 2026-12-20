import { CopyPlus } from "lucide-react";
import { Button } from "@orbit/ui/button";

interface CopyNoteButtonProps {
  /** Handles activation of the control. */
  onClick: () => void;
  /** Hide the visible label while retaining the accessible name. */
  iconOnly?: boolean;
}

export function CopyNoteButton({ onClick, iconOnly }: CopyNoteButtonProps) {
  return (
    <Button
      id="create-note-copy"
      variant="ghost"
      size="xs"
      className="copy-note-button"
      type="button"
      title="Create copy of note"
      aria-label="Create copy of note"
      data-workspace-command=""
      aria-haspopup="dialog"
      onClick={onClick}
    >
      <CopyPlus />
      {!iconOnly && <span>Create copy</span>}
    </Button>
  );
}
