import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@orbit/ui/components/ui/table";
import type { forecastSeries } from "./series";
import { Button } from "@orbit/ui/button";
export function ForecastTable({
  bars,
  browse,
  pending,
}: {
  bars: ReturnType<typeof forecastSeries>["bars"];
  browse: (lower: number, upper: number) => void;
  pending: boolean;
}) {
  const rows = cumulativeRows(bars);
  return (
    <div className="max-h-64 overflow-auto" role="region" aria-label="Forecast table" tabIndex={0}>
      <Table aria-label="Scheduled cards by due range">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Due range</TableHead>
            <TableHead scope="col" className="text-right">
              Cards
            </TableHead>
            <TableHead scope="col" className="text-right">
              Running total
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ bar, cumulative }) => {
            return (
              <TableRow key={bar.lower}>
                <TableHead scope="row">{bar.label}</TableHead>
                <TableCell className="text-right tabular-nums">
                  {bar.values[0] ? (
                    <Button
                      variant="link"
                      size="xs"
                      disabled={pending}
                      aria-label={`Browse ${bar.values[0]} cards · ${bar.label}`}
                      onClick={() => browse(bar.lower, bar.upper)}
                    >
                      {bar.values[0].toLocaleString()}
                    </Button>
                  ) : (
                    "0"
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {cumulative.toLocaleString()}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function cumulativeRows(bars: ReturnType<typeof forecastSeries>["bars"]) {
  let cumulative = 0;
  return bars.map((bar) => {
    cumulative += bar.values[0];
    return { bar, cumulative };
  });
}
