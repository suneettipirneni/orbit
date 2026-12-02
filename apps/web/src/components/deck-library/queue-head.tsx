import { TableHeader, TableHead, TableRow } from "@orbit/ui/components/ui/table";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { Button } from "@orbit/ui/button";
import type { QueueColumn, QueueOrder } from "./queue-order";

export function QueueHead({
  order,
  sort,
  actions,
}: {
  order?: QueueOrder;
  actions?: boolean;
  sort: (column: QueueColumn) => void;
}) {
  return (
    <TableHeader>
      <TableRow>
        <TableHead scope="col" className="h-8">
          Deck
        </TableHead>
        <TableHead scope="col" className="deck-path h-8">
          Parent deck
        </TableHead>
        {(["new", "learning", "review", "available", "total"] as const).map((key) => {
          const direction = order?.column === key ? order.direction : undefined;
          const Icon =
            direction === "ascending"
              ? ArrowUp
              : direction === "descending"
                ? ArrowDown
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
                className="queue-sort px-1"
                aria-label={"Sort by " + key}
                onClick={() => sort(key)}
              >
                {key}
                <Icon aria-hidden="true" />
              </Button>
            </TableHead>
          );
        })}
        {actions && (
          <TableHead className="w-20">
            <span className="sr-only">Actions</span>
          </TableHead>
        )}
      </TableRow>
    </TableHeader>
  );
}
