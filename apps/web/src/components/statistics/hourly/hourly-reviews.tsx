import { Skeleton } from "@orbit/ui/components/ui/skeleton";

import { AsyncContent } from "../../../lib/async-content";
import { Table2 } from "lucide-react";
import { hourlyPeriods, type HourlyPeriod } from "@orbit/contracts";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { FieldError } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";
import { useHourlyReviews } from "../use-statistics";
import { number, percent } from "../series";
import { lazy } from "react";
import { HourTable } from "./hour-table";

const HourChart = lazy(() => import("./hour-chart").then((m) => ({ default: m.HourChart })));

const ranges = hourlyPeriods.map((value) => ({
  value,
  label: value ? "Last " + value + " days" : "All time",
}));

interface HourlyReviewsProps {
  /** Search expression used to narrow the results. */
  search: string;
  /** Study days included in this view. */
  days: HourlyPeriod;
  /** Reference to the table containing these rows. */
  table: boolean;
  /** Updates the days for this view. */
  setDays: (value: HourlyPeriod) => void;
  /** Updates the table for this view. */
  setTable: (value: boolean) => void;
  /** Version used to detect changes to the hourly reviews. */
  revision: number;
}

export function HourlyReviews({
  search,
  days,
  table,
  setDays,
  setTable,
  revision,
}: HourlyReviewsProps) {
  const { data: hours, source } = useHourlyReviews(days, search, revision);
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
          changeAction={(value) => setDays(Number(value) as HourlyPeriod)}
        />
        <Toggle
          size="lg"
          variant="outline"
          aria-label="Show hourly table"
          pressed={table}
          onPressedChange={setTable}
        >
          <Table2 />
          Table
        </Toggle>
      </header>
      <AsyncContent source={source} fallback={<HourlyLoading />}>
        {({ data: hours, error }) =>
          !hours ? (
            <FieldError>{error}</FieldError>
          ) : !hours.some((hour) => hour.total) ? (
            <p role="status" className="text-muted-foreground">
              No learning, review or relearning answers in this period.
            </p>
          ) : table ? (
            <HourTable hours={hours} />
          ) : (
            <HourChart hours={hours} />
          )
        }
      </AsyncContent>
    </section>
  );
}

export function HourlyLoading() {
  return (
    <div
      role="status"
      aria-label="Loading hourly reviews"
      className="grid min-h-48 content-start gap-4 py-3"
    >
      <Skeleton className="h-5 w-36" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
