import { ReviewCount, type BrowseReviews } from "./review-count";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import type { StudyDay } from "@orbit/contracts";
import { duration, percent, ratings, sum, totals } from "./series";

interface ReviewResponsesProps {
  /** Review activity grouped by study day. */
  history: StudyDay[];
  /** Opens matching cards in the browser. */
  browse: BrowseReviews;
}

export function ReviewResponses({ history, browse }: ReviewResponsesProps) {
  const counts = totals(history, "answers");
  const times = totals(history, "milliseconds");
  const answers = sum(counts);
  const time = sum(times);
  return (
    <Table
      viewport={{ className: "table-scroll" }}
      className="response-table"
      aria-label="Review responses"
    >
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Rating</TableHead>
          {[...ratings, "Total"].map((r, i) => (
            <TableHead key={r} className="text-right" scope="col">
              {i < ratings.length && <span aria-hidden="true" className={"rating-key r" + i} />}
              {r}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableHead scope="row">Answers</TableHead>
          {[...counts, answers].map((count, index) => (
            <TableCell data-numeric key={index}>
              <ReviewCount
                count={count}
                label={
                  index < 4
                    ? "Browse cards rated " + ratings[index] + " in this period"
                    : "Browse reviewed cards in this period"
                }
                onClick={() =>
                  browse(
                    history[0].startMs,
                    history.at(-1)!.startMs,
                    index < 4 ? index + 1 : undefined,
                  )
                }
              />
            </TableCell>
          ))}
        </TableRow>
        {[
          ["Share", ...counts.map((n) => percent(n, answers)), percent(answers, answers)],
          [
            "Avg. time",
            ...times.map((t, i) => (counts[i] ? duration(t / counts[i]) : "—")),
            answers ? duration(time / answers) : "—",
          ],
        ].map(([label, ...values]) => (
          <TableRow key={label}>
            <TableHead scope="row">{label}</TableHead>
            {values.map((v, i) => (
              <TableCell data-numeric key={i}>
                {v}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
