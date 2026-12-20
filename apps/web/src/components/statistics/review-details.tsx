import { CalendarDays, ChartNoAxesColumn, Clock3 } from "lucide-react";
import { Card } from "@orbit/ui/components/ui/card";
import type { ReactNode } from "react";
import { ReviewCount, type BrowseReviews } from "./review-count";
import { TabsList, TabsTrigger, TabsContent } from "@orbit/ui/components/ui/tabs";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableMeasure,
  TableBody,
} from "@orbit/ui/components/ui/table";
import type { StudyDay } from "@orbit/contracts";
import { dateLabel, duration, number, ratings, sum } from "./series";
import { ReviewResponses } from "./review-responses";

interface DailyReviewTableProps {
  /** Review activity grouped by study day. */
  history: StudyDay[];
  /** Opens matching cards in the browser. */
  browse: BrowseReviews;
}

export function DailyReviewTable({ history, browse }: DailyReviewTableProps) {
  const peak = history.reduce((highest, day) => Math.max(highest, sum(day.answers)), 0);
  return (
    <Table
      viewport={{
        className: "daily-scroll",
        role: "region",
        "aria-label": "Daily review history",
        tabIndex: 0,
      }}
      className="response-table daily-table"
      aria-label="Daily reviews"
    >
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Study day</TableHead>
          <TableHead className="text-right" scope="col">
            Reviews
          </TableHead>
          {ratings.map((label, index) => (
            <TableHead className="text-right" scope="col" key={label}>
              <i className={"rating-key r" + index} />
              {label}
            </TableHead>
          ))}
          <TableHead className="text-right" scope="col">
            Review time
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {history.toReversed().map((day) => (
          <TableRow key={day.date}>
            <TableHead scope="row" className="h-table-row">
              <time dateTime={day.date}>
                {dateLabel(day.date, { weekday: "short", month: "short", day: "numeric" })}
              </time>
            </TableHead>
            <TableCell data-numeric className="py-0">
              <TableMeasure value={sum(day.answers)} max={peak}>
                <ReviewCount
                  count={sum(day.answers)}
                  label={"Browse cards reviewed on " + day.date}
                  onClick={() => browse(day.startMs, day.startMs)}
                />
              </TableMeasure>
            </TableCell>
            {day.answers.map((value, i) => (
              <TableCell
                data-numeric
                className="py-0"
                data-empty={value === 0 || undefined}
                key={ratings[i]}
              >
                {number(value)}
              </TableCell>
            ))}
            <TableCell data-numeric className="py-0">
              {duration(sum(day.milliseconds))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const views = [
  ["daily", "Daily reviews", "Daily", CalendarDays],
  ["responses", "Review responses", "Responses", ChartNoAxesColumn],
  ["hourly", "Hourly reviews", "Hourly", Clock3],
] as const;

interface ReviewDetailsProps {
  /** Review activity grouped by study day. */
  history: StudyDay[];
  /** Opens matching cards in the browser. */
  browse: BrowseReviews;
  /** Review activity grouped by hour. */
  hourly: ReactNode;
}

export function ReviewDetails({ history, browse, hourly }: ReviewDetailsProps) {
  return (
    <Card className="review-details gap-0 py-0">
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 @max-[480px]:p-2">
        <h2 className="text-object @max-[480px]:sr-only">Review breakdown</h2>
        <TabsList
          activateOnFocus
          variant="segmented"
          aria-label="Review breakdown"
          className="bg-chrome @max-[480px]:w-full"
        >
          {views.map(([value, label, short, Icon]) => (
            <TabsTrigger key={value} value={value} aria-label={label} className="group/review">
              <Icon
                aria-hidden="true"
                className="size-3.5 group-data-active/review:text-primary @max-[360px]:hidden"
              />
              {short}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value="daily">
        <DailyReviewTable history={history} browse={browse} />
      </TabsContent>
      <TabsContent value="responses">
        <ReviewResponses history={history} browse={browse} />
      </TabsContent>
      <TabsContent value="hourly">{hourly}</TabsContent>
    </Card>
  );
}
