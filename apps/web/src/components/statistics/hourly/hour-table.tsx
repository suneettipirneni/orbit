import type { ReviewHour } from "@orbit/contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@orbit/ui/components/ui/table";
import { number, percent } from "../series";
import { hourLabel } from "./hour-chart";

export function HourTable({ hours }: { hours: ReviewHour[] }) {
  return (
    <div className="daily-scroll" role="region" aria-label="Hourly review table" tabIndex={0}>
      <Table aria-label="Reviews by local hour" className="response-table min-w-0">
        <TableHeader>
          <TableRow>
            {["Hour", "Reviews", "Correct", "Accuracy"].map((title) => (
              <TableHead key={title} scope="col">
                {title}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {hours.map(({ total, correct }, hour) => (
            <TableRow key={hour}>
              <TableHead scope="row">{hourLabel(hour)}</TableHead>
              <TableCell>{number(total)}</TableCell>
              <TableCell>{number(correct)}</TableCell>
              <TableCell>{percent(correct, total)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
