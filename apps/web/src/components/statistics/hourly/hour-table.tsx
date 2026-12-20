import type { ReviewHour } from "@orbit/contracts";
import {
  Table,
  TableMeasure,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@orbit/ui/components/ui/table";
import { hourLabel, number, percent } from "../series";

interface HourTableProps {
  /** Hours included in this report. */
  hours: ReviewHour[];
}

export function HourTable({ hours }: HourTableProps) {
  return (
    <Table
      viewport={{
        className: "daily-scroll",
        role: "region",
        "aria-label": "Hourly review table",
        tabIndex: 0,
      }}
      aria-label="Reviews by local hour"
      className="response-table min-w-0 @max-[380px]:[&_td]:px-1 @max-[380px]:[&_th]:px-1"
    >
      <TableHeader>
        <TableRow>
          {["Hour", "Reviews", "Correct", "Accuracy"].map((title) => (
            <TableHead key={title} scope="col" data-numeric={title !== "Hour"}>
              {title}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {hours.map(({ total, correct }, hour) => (
          <TableRow key={hour}>
            <TableHead scope="row">{hourLabel(hour)}</TableHead>
            <TableCell data-numeric data-empty={!total || undefined}>
              {number(total)}
            </TableCell>
            <TableCell data-numeric data-empty={!total || undefined}>
              {number(correct)}
            </TableCell>
            <TableCell data-numeric>
              <TableMeasure value={correct} max={total}>
                {percent(correct, total)}
              </TableMeasure>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
