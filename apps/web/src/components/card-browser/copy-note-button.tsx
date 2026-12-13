import { CopyPlus } from "lucide-react";
import { Button } from "@orbit/ui/button";

export function CopyNoteButton({ onClick, iconOnly }: { onClick: () => void; iconOnly?: boolean }) {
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
