import { CopyPlus } from "lucide-react";
import { Button } from "@orbit/ui/button";

export function CopyNoteButton({ onClick }: { onClick: () => void }) {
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
      <span>Create copy</span>
    </Button>
  );
}
