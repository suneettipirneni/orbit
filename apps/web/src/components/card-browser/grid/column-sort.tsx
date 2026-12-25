import { Button } from "@orbit/ui/button";
import type { CardSort } from "@orbit/contracts";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";

interface ColumnSortProps {
  /** Visible column heading. */
  label: string;
  /** Only the active column has a direction. */
  order?: CardSort["direction"];
  /** Change the ordering of the visible results. */
  onSort: () => void;
}

export function ColumnSort({ label, order, onSort }: ColumnSortProps) {
  const Icon = order === "asc" ? ChevronUp : order === "desc" ? ChevronDown : ChevronsUpDown;
  return (
    <Button
      variant="ghost"
      size="xs"
      className="grid-sort justify-start px-0 hover:bg-transparent"
      aria-label={"Sort by " + label.toLowerCase()}
      onClick={onSort}
    >
      <span className="relative flex min-w-0 items-center gap-0.5">
        <span className="truncate">{label}</span>
        <Icon className="size-2.5" aria-hidden="true" />
      </span>
    </Button>
  );
}
