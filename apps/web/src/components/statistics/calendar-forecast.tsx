import type { ReportRequest } from "./use-statistics";
import type { BrowseReviews } from "./review-count";
import { ReviewCalendar } from "./review-calendar";
import type { StudyStatistics } from "@orbit/contracts";
import { DueForecast } from "./forecast/due-forecast";
export function CalendarForecast({
  data,
  forecast,
  browse,
  browseCards,
}: {
  data: StudyStatistics;
  forecast: ReportRequest["forecast"];
  browse: BrowseReviews;
  browseCards: (query: string) => void;
}) {
  return (
    <div className="stat-pair">
      <ReviewCalendar history={data.history} browse={browse} />
      <DueForecast source={forecast} data={data} browse={browseCards} />
    </div>
  );
}
