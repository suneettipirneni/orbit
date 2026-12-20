import { Star } from "lucide-react";
import { Button } from "@orbit/ui/button";

export function hasNoteMark(tags: string[]) {
  return tags.some((tag) => tag.toLowerCase() === "marked");
}

interface NoteMarkIconProps {
  /** Whether the note has the marked tag. */
  marked: boolean;
}

export function NoteMarkIcon({ marked }: NoteMarkIconProps) {
  return (
    <Star
      aria-hidden="true"
      className={
        marked
          ? "size-3 shrink-0 fill-(--phase-learning) text-(--phase-learning)"
          : "size-3 shrink-0"
      }
    />
  );
}

interface MarkButtonProps {
  /** Whether the note has the marked tag. */
  marked: boolean;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Whether the operation applies to multiple records. */
  bulk?: boolean;
  /** Command associated with this action. */
  command: boolean;
  /** Reports the edited value to the owner. */
  change: () => void;
}

export function MarkButton({ marked, busy, bulk, command, change }: MarkButtonProps) {
  const verb = marked ? "Unmark" : "Mark";
  const label = verb + (bulk ? " selected notes" : " note");
  return (
    <Button
      data-workspace-command={command ? "toggle-note-mark" : undefined}
      className={bulk ? "batch-secondary-action" : undefined}
      variant="ghost"
      size={bulk ? "sm" : "icon-xs"}
      disabled={busy}
      title={label}
      aria-label={label}
      onClick={change}
    >
      <NoteMarkIcon marked={marked} />
      {bulk && <span>{verb}</span>}
    </Button>
  );
}
