import {
  Table,
  TableMeasure,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@orbit/ui/components/ui/table";
import type { forecastSeries } from "./series";
import { Button } from "@orbit/ui/button";
interface ForecastTableProps {
  /** Data points grouped by chart category. */
  bars: ReturnType<typeof forecastSeries>["bars"];
  /** Opens the matching cards in the browser. */
  browse: (lower: number, upper: number) => void;
  /** Whether the current action is waiting for completion. */
  pending: boolean;
}

export function ForecastTable({ bars, browse, pending }: ForecastTableProps) {
  const rows = cumulativeRows(bars);
  const total = rows.at(-1)?.cumulative ?? 0;
  return (
    <Table
      viewport={{
        className: "mb-3 max-h-64 rounded-control border",
        role: "region",
        "aria-label": "Forecast table",
        tabIndex: 0,
      }}
      aria-label="Scheduled cards by due range"
    >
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
              <TableCell data-numeric className="py-0.5">
                {bar.values[0] ? (
                  <Button
                    className="px-0"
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
              <TableCell data-numeric className="py-0.5">
                <TableMeasure value={cumulative} max={total}>
                  {cumulative.toLocaleString()}
                </TableMeasure>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function cumulativeRows(bars: ReturnType<typeof forecastSeries>["bars"]) {
  let cumulative = 0;
  return bars.map((bar) => {
    cumulative += bar.values[0];
    return { bar, cumulative };
  });
}
