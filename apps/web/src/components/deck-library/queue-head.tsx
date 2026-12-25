import { TableHeader, TableHead, TableRow } from "@orbit/ui/components/ui/table";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
import { Button } from "@orbit/ui/button";
import type { QueueColumn, QueueOrder } from "./queue-order";

interface QueueHeadProps {
  /** Ordering rule used to arrange the entries. */
  order?: QueueOrder;
  /** Changes the ordering of the result rows. */
  sort: (column: QueueColumn) => void;
}

export function QueueHead({ order, sort }: QueueHeadProps) {
  return (
    <TableHeader>
      <TableRow>
        <TableHead scope="col" className="h-8 text-muted-foreground @max-[601px]:pl-2">
          Deck
        </TableHead>
        {(["new", "learning", "review", "available", "total"] as const).map((key) => {
          const direction = order?.column === key ? order.direction : undefined;
          const Icon =
            direction === "ascending"
              ? ChevronUp
              : direction === "descending"
                ? ChevronDown
                : ChevronsUpDown;
          return (
            <TableHead
              key={key}
              scope="col"
              className={
                key === "available" ? "deck-available h-8 px-0 text-center" : "h-8 px-0 text-center"
              }
              aria-sort={direction}
            >
              <Button
                variant="ghost"
                size="xs"
                className="queue-sort w-full border-0 px-0 font-medium text-muted-foreground"
                aria-label={"Sort by " + key}
                onClick={() => sort(key)}
              >
                <span className="relative flex items-center">
                  {(key === "new" || key === "learning" || key === "review") && (
                    <span
                      aria-hidden="true"
                      className="queue-phase"
                      style={{ backgroundColor: "var(--mark-" + key + ")" }}
                    />
                  )}
                  {key}
                  <Icon className="size-2.5" aria-hidden="true" />
                </span>
              </Button>
            </TableHead>
          );
        })}
        <TableHead className="w-24">
          <span className="sr-only">Actions</span>
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}
