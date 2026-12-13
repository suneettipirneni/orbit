import type { CoreCollection } from "@orbit/anki-core";
import { studyTiming } from "./library.ts";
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
interface FutureDue {
  futureDue: Histogram;
  haveBacklog: boolean;
  dailyLoad: number;
}

export function cardDistributionCommands(core: CoreCollection) {
  // Keep one forecast per open collection. Arbitrary Anki searches can depend
  // on the time of day, so only reuse the deck scopes emitted by Statistics.
  let lastForecast:
    | {
        search: string;
        cutoff: number;
        today: number;
        changes: number;
        version: number;
        result: FutureDue;
      }
    | undefined;
  async function forecast(search: string) {
    const load = async () =>
      (await core.invokeAsync<{ futureDue: FutureDue }>("Graphs", { search, days: 1 })).futureDue;
    if (search && !/^did:\d+(?: OR did:\d+)*$/.test(search)) return load();
    const { today, cutoff } = studyTiming(core);
    const [[changes, version]] = core.query(
      "SELECT total_changes(), data_version FROM pragma_data_version",
    );
    if (
      lastForecast &&
      lastForecast.search === search &&
      lastForecast.today === today &&
      lastForecast.cutoff === cutoff &&
      lastForecast.changes === changes &&
      lastForecast.version === version
    )
      return lastForecast.result;
    const result = await load();
    // The owner serializes commands. Graphs populates a temporary table, so
    // record its own connection's change counter after the query completes.
    lastForecast = {
      search,
      today,
      cutoff,
      version: Number(version),
      changes: Number(core.query("SELECT total_changes()")[0][0]),
      result,
    };
    return result;
  }

  const preferences = () =>
    core.invoke<{ cardCountsSeparateInactive: boolean; futureDueShowBacklog: boolean }>(
      "GetGraphPreferences",
    );
  return {
    forecastCardSearch(input: Commands["forecastCardSearch"]["input"]) {
      return forecastCardSearch(core, input);
    },
    async dueForecast({ search }: { search: string }): Promise<Commands["dueForecast"]["output"]> {
      const futureDue = await forecast(search);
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
