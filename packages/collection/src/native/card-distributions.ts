import type { CoreCollection } from "@orbit/anki-core";
import { distributionCardSearch } from "./distribution-search.ts";
import { forecastCardSearch } from "./forecast-search.ts";
import type { CardDistributions, Commands, Histogram } from "@orbit/contracts";

interface Graphs {
  cardCounts: CardDistributions["cardCounts"];
  intervals: { intervals: Histogram };
  eases: { eases: Histogram };
  difficulty: { eases: Histogram };
  stability: { intervals: Histogram };
  retrievability: { retrievability: Histogram };
  fsrs: boolean;
}
export function cardDistributionCommands(core: CoreCollection) {
  const preferences = () =>
    core.invoke<{ cardCountsSeparateInactive: boolean; futureDueShowBacklog: boolean }>(
      "GetGraphPreferences",
    );
  return {
    forecastCardSearch(input: Commands["forecastCardSearch"]["input"]) {
      return forecastCardSearch(core, input);
    },
    async dueForecast({ search }: { search: string }): Promise<Commands["dueForecast"]["output"]> {
      const { futureDue } = await core.invokeAsync<{
        futureDue: { futureDue: Histogram; haveBacklog: boolean; dailyLoad: number };
      }>("Graphs", { search, days: 1 });
      return {
        days: futureDue.futureDue,
        haveBacklog: futureDue.haveBacklog,
        dailyLoad: futureDue.dailyLoad,
        showBacklog: preferences().futureDueShowBacklog,
      };
    },
    setForecastBacklog({ show }: { show: boolean }) {
      core.invoke("SetGraphPreferences", { ...preferences(), futureDueShowBacklog: show });
      return null;
    },
    distributionCardSearch(input: Commands["distributionCardSearch"]["input"]) {
      return distributionCardSearch(core, input);
    },
    async cardDistributions({ search }: { search: string }): Promise<CardDistributions> {
      // Only current card properties are used. A short history window limits revlog reads.
      const graphs = await core.invokeAsync<Graphs>("Graphs", { search, days: 1 });
      return {
        cardCounts: graphs.cardCounts,
        intervals: graphs.intervals.intervals,
        ease: graphs.eases.eases,
        difficulty: graphs.difficulty.eases,
        stability: graphs.stability.intervals,
        retrievability: graphs.retrievability.retrievability,
        fsrs: graphs.fsrs,
        separateInactive: preferences().cardCountsSeparateInactive,
      };
    },
    setGraphInactivePreference({ separate }: { separate: boolean }) {
      core.invoke("SetGraphPreferences", {
        ...preferences(),
        cardCountsSeparateInactive: separate,
      });
      return null;
    },
  };
}
