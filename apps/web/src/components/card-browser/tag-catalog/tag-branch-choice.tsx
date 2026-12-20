import { GripVertical } from "lucide-react";
import { FieldLabel } from "@orbit/ui/components/ui/field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";

interface TagBranchChoiceProps {
  /** Name identifying this tag branch choice. */
  name: string;
  /** Whether this item belongs to the current selection. */
  selected: boolean;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Whether the deck is populated by a search. */
  filtered: boolean;
  /** Updates membership in the checked selection. */
  check: (name: string, on: boolean) => void;
}

export function TagBranchChoice({ name, selected, busy, filtered, check }: TagBranchChoiceProps) {
  const parts = name.split("::");
  return (
    <FieldLabel className="min-h-8 w-full cursor-pointer items-center px-2 text-control font-normal">
      <Checkbox
        checked={selected}
        disabled={busy}
        onCheckedChange={(on) => check(name, on)}
        aria-label={"Select " + name}
      />
      <span
        className="min-w-0 flex-1 truncate"
        style={{
          paddingInlineStart: filtered ? 0 : Math.min(parts.length - 1, 5) * 12,
        }}
        title={name}
      >
        {filtered ? name : parts.at(-1)}
      </span>
      <GripVertical
        aria-hidden="true"
        className="size-3.5 shrink-0 cursor-grab text-muted-foreground"
      />
    </FieldLabel>
  );
}
