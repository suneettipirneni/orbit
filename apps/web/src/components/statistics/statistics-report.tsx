import type { ReportRequest } from "./use-statistics";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import type { ReactNode } from "react";
import type { StudyStatistics } from "@orbit/contracts";
import { useReviewDrilldown } from "./use-review-drilldown";
import { CalendarForecast } from "./calendar-forecast";
import { ReviewDetails } from "./review-details";
import { StatisticsSummary } from "./statistics-summary";

interface StatisticsReportProps {
  /** Snapshot used to render the statistics report. */
  data: StudyStatistics;
  /** Estimated workload for upcoming study days. */
  forecast: ReportRequest["forecast"];
  /** Identifier of the deck in the collection. */
  deckId?: number;
  /** Review activity grouped by hour. */
  hourly: ReactNode;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
}

export function StatisticsReport({
  data,
  forecast,
  deckId,
  hourly,
  browse,
}: StatisticsReportProps) {
  const { browseReviews, error } = useReviewDrilldown(deckId, browse);
  return (
    <>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <StatisticsSummary data={data} />
      <ReviewDetails history={data.history} browse={browseReviews} hourly={hourly} />
      <CalendarForecast
        forecast={forecast}
        data={data}
        browse={browseReviews}
        browseCards={browse}
      />
    </>
  );
}
