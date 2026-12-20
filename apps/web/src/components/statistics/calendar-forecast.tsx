import type { ReportRequest } from "./use-statistics";
import type { BrowseReviews } from "./review-count";
import { ReviewCalendar } from "./review-calendar";
import type { StudyStatistics } from "@orbit/contracts";
import { DueForecast } from "./forecast/due-forecast";
interface CalendarForecastProps {
  /** Snapshot used to render the calendar forecast. */
  data: StudyStatistics;
  /** Estimated workload for upcoming study days. */
  forecast: ReportRequest["forecast"];
  /** Opens matching cards in the browser. */
  browse: BrowseReviews;
  /** Opens the matching cards in the browser. */
  browseCards: (query: string) => void;
}

export function CalendarForecast({ data, forecast, browse, browseCards }: CalendarForecastProps) {
  return (
    <div className="stat-pair">
      <ReviewCalendar history={data.history} browse={browse} />
      <DueForecast source={forecast} data={data} browse={browseCards} />
    </div>
  );
}
