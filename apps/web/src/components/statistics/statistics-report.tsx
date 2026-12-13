import type { ReportRequest } from "./use-statistics";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import type { ReactNode } from "react";
import type { StudyStatistics } from "@orbit/contracts";
import { useReviewDrilldown } from "./use-review-drilldown";
import { CalendarForecast } from "./calendar-forecast";
import { ReviewDetails } from "./review-details";
import { StatisticsSummary } from "./statistics-summary";

export function StatisticsReport({
  data,
  forecast,
  deckId,
  hourly,
  browse,
}: {
  data: StudyStatistics;
  forecast: ReportRequest["forecast"];
  deckId?: number;
  hourly: ReactNode;
  browse: (query: string) => void;
}) {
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
