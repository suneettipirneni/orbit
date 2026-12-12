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
        <TableHead scope="col" className="h-8 text-muted-foreground">
          Deck
        </TableHead>
        <TableHead scope="col" className="deck-path h-8 text-muted-foreground">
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
                className="queue-sort px-0 font-medium text-muted-foreground"
                aria-label={"Sort by " + key}
                onClick={() => sort(key)}
              >
                {(key === "new" || key === "learning" || key === "review") && (
                  <span
                    aria-hidden="true"
                    className="queue-phase"
                    style={{ backgroundColor: "var(--phase-" + key + ")" }}
                  />
                )}
                {key}
                <Icon aria-hidden="true" />
              </Button>
            </TableHead>
          );
        })}
        {actions && (
          <TableHead className="w-24">
            <span className="sr-only">Actions</span>
          </TableHead>
        )}
      </TableRow>
    </TableHeader>
  );
}
