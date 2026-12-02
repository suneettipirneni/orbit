import type { ReactNode } from "react";
import { ReviewCount, type BrowseReviews } from "./review-count";
import { TabsList, TabsTrigger, TabsContent } from "@orbit/ui/components/ui/tabs";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import type { StudyDay } from "@orbit/contracts";
import { dateLabel, duration, number, ratings, sum } from "./series";
import { ReviewResponses } from "./review-responses";

function DailyReviewTable({ history, browse }: { history: StudyDay[]; browse: BrowseReviews }) {
  return (
    <div className="daily-scroll" role="region" aria-label="Daily review history" tabIndex={0}>
      <Table className="response-table daily-table" aria-label="Daily reviews">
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
              <TableCell className="py-0">
                <ReviewCount
                  count={sum(day.answers)}
                  label={"Browse cards reviewed on " + day.date}
                  onClick={() => browse(day.startMs, day.startMs)}
                />
              </TableCell>
              {day.answers.map((value, i) => (
                <TableCell className="py-0" key={ratings[i]}>
                  {number(value)}
                </TableCell>
              ))}
              <TableCell className="py-0">{duration(sum(day.milliseconds))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

export function ReviewDetails({
  history,
  browse,
  hourly,
}: {
  history: StudyDay[];
  browse: BrowseReviews;
  hourly: ReactNode;
}) {
  return (
    <section className="review-details flex flex-col">
      <TabsList variant="line" aria-label="Review breakdown" className="review-views">
        {[
          ["daily", "Daily reviews", "Daily"],
          ["responses", "Review responses", "Responses"],
          ["hourly", "Hourly reviews", "Hourly"],
        ].map(([value, label, short]) => (
          <TabsTrigger key={value} value={value} aria-label={label}>
            <span className="@max-[360px]:hidden">{label}</span>
            <span className="@min-[360px]:hidden">{short}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="daily">
        <DailyReviewTable history={history} browse={browse} />
      </TabsContent>
      <TabsContent value="responses">
        <ReviewResponses history={history} browse={browse} />
      </TabsContent>
      <TabsContent value="hourly">{hourly}</TabsContent>
    </section>
  );
}
