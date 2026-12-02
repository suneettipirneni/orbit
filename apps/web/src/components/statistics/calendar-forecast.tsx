import type { BrowseReviews } from "./review-count";
import { ReviewCalendar } from "./review-calendar";
import type { StudyStatistics } from "@orbit/contracts";
import { DueForecast } from "./forecast/due-forecast";
export function CalendarForecast({
  data,
  browse,
  browseCards,
}: {
  data: StudyStatistics;
  browse: BrowseReviews;
  browseCards: (query: string) => void;
}) {
  return (
    <div className="stat-pair">
      <ReviewCalendar history={data.history} browse={browse} />
      <DueForecast data={data} browse={browseCards} />
    </div>
  );
}
