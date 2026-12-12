import { Star } from "lucide-react";
import { Button } from "@orbit/ui/button";

export function hasNoteMark(tags: string[]) {
  return tags.some((tag) => tag.toLowerCase() === "marked");
}

export function NoteMarkIcon({ marked }: { marked: boolean }) {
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

export function MarkButton({
  marked,
  busy,
  bulk,
  command,
  change,
}: {
  marked: boolean;
  busy: boolean;
  bulk?: boolean;
  command: boolean;
  change: () => void;
}) {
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
