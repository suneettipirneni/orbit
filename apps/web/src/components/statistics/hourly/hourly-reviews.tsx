import { Table2 } from "lucide-react";
import { hourlyPeriods, type HourlyPeriod } from "@orbit/contracts";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { FieldError } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { useHourlyReviews } from "../use-statistics";
import { number, percent } from "../series";
import { HourChart } from "./hour-chart";
import { HourTable } from "./hour-table";

const ranges = hourlyPeriods.map((value) => ({
  value,
  label: value ? "Last " + value + " days" : "All time",
}));

export function HourlyReviews({
  search,
  days,
  table,
  setDays,
  setTable,
  revision,
}: {
  search: string;
  days: HourlyPeriod;
  table: boolean;
  setDays: (value: HourlyPeriod) => void;
  setTable: (value: boolean) => void;
  revision: number;
}) {
  const { data: hours, error } = useHourlyReviews(days, search, revision);
  const total = hours?.reduce((s, h) => s + h.total, 0) ?? 0;
  const correct = hours?.reduce((s, h) => s + h.correct, 0) ?? 0;
  return (
    <section aria-label="Hourly reviews" className="min-w-0 border-t px-3 py-3">
      <header className="mb-3 flex flex-wrap items-center gap-2">
        {total > 0 && (
          <p className="mr-auto text-control tabular-nums">
            <strong className="font-medium">
              {number(total)} {total === 1 ? "review" : "reviews"}
            </strong>
            <span className="text-muted-foreground"> · {percent(correct, total)} correct</span>
          </p>
        )}
        <SelectField
          aria-label="Hourly review period"
          value={days}
          items={ranges}
          onValueChange={(value) => setDays(Number(value) as HourlyPeriod)}
        />
        <Toggle
          size="sm"
          variant="outline"
          aria-label="Show hourly table"
          pressed={table}
          onPressedChange={setTable}
        >
          <Table2 />
          Table
        </Toggle>
      </header>
      {error ? (
        <FieldError>{error}</FieldError>
      ) : !hours ? (
        <p role="status">Loading hourly reviews…</p>
      ) : !total ? (
        <p role="status" className="text-muted-foreground">
          No learning, review or relearning answers in this period.
        </p>
      ) : table ? (
        <HourTable hours={hours} />
      ) : (
        <HourChart hours={hours} />
      )}
    </section>
  );
}
