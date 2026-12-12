import { Badge } from "@orbit/ui/components/ui/badge";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@orbit/ui/components/ui/table";
import { Button } from "@orbit/ui/button";
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { ReviewEvent } from "@orbit/contracts";
import { date, time, seconds, interval } from "./format";

const labels = ["", "Again", "Hard", "Good", "Easy"];
export function ReviewHistory({ log }: { log: ReviewEvent[] }) {
  const [oldest, setOldest] = useState(false);
  const [limit, setLimit] = useState(30);
  const rows = oldest ? log.slice(-limit).reverse() : log.slice(0, limit);
  return (
    <div className="info-history">
      <Table aria-label="Review log">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">#</TableHead>
            <TableHead scope="col" aria-sort={oldest ? "ascending" : "descending"}>
              <Button
                variant="ghost"
                className="px-0"
                size="xs"
                onClick={() => {
                  setOldest(!oldest);
                  setLimit(30);
                }}
              >
                Date {oldest ? <ArrowUp /> : <ArrowDown />}
              </Button>
            </TableHead>
            <TableHead scope="col">Rating</TableHead>
            <TableHead scope="col" data-numeric>
              Interval
            </TableHead>
            <TableHead scope="col" data-numeric>
              Time
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => {
            const ordinal = oldest ? i + 1 : log.length - i;
            return (
              <TableRow key={ordinal}>
                <TableCell className="text-caption text-muted-foreground">{ordinal}</TableCell>
                <TableCell>
                  <time dateTime={new Date(row.timestamp * 1000).toISOString()}>
                    {date(row.timestamp)} <span>{time(row.timestamp)}</span>
                  </time>
                </TableCell>
                <TableCell>
                  <Badge variant="ghost" title={row.kind} data-rating={row.rating}>
                    {row.rating >= 1 && row.rating <= 4 && (
                      <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full bg-[var(--rating-color)]"
                      />
                    )}
                    {labels[row.rating] || row.kind}
                  </Badge>
                </TableCell>
                <TableCell data-numeric>{interval(row.intervalSeconds)}</TableCell>
                <TableCell data-numeric>
                  {row.rating || row.seconds ? seconds(row.seconds) : "—"}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {log.length > limit && (
        <Button variant="ghost" className="more-reviews" onClick={() => setLimit(limit + 30)}>
          Show more entries
        </Button>
      )}
    </div>
  );
}
