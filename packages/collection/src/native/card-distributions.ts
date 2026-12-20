import type { CoreCollection } from "@orbit/anki.js";
import { studyTiming } from "./library.ts";
import { distributionCardSearch } from "./distribution-search.ts";
import { forecastCardSearch } from "./forecast-search.ts";
import type { CardDistributions, Commands, Histogram } from "@orbit/contracts";

interface Graphs {
  /** Card totals grouped by category. */
  cardCounts: CardDistributions["cardCounts"];
  /** Histogram of scheduled review intervals. */
  intervals: { intervals: Histogram };
  /** Distribution of card ease factors. */
  eases: { eases: Histogram };
  /** FSRS estimate of how difficult the card is to remember. */
  difficulty: { eases: Histogram };
  /** FSRS memory stability in days. */
  stability: { intervals: Histogram };
  /** Estimated probability of recalling the card. */
  retrievability: { retrievability: Histogram };
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
}
interface FutureDue {
  /** Upcoming reviews grouped by due day. */
  futureDue: Histogram;
  /** Whether reviews from earlier days remain overdue. */
  haveBacklog: boolean;
  /** Estimated reviews per day. */
  dailyLoad: number;
}

// Anki's Graphs RPC builds every graph, including review history and FSRS
// distributions. For the whole collection we only need the scheduler columns.
// Preserve native card-id order and f32 accumulation (including buried cards
// in daily load) so even values close to a whole number round identically.
function collectionForecast(core: CoreCollection, today: number, cutoff: number): FutureDue {
  const futureDue: Histogram = {};
  let haveBacklog = false;
  let load = 0;
  // Bound the size of the JSON crossing the Node-API bridge. Commands on
  // this connection are serialized. The caller checks for external commits.
  let after: number | undefined;
  for (;;) {
    const rows = core.query(
      `SELECT id, queue, CASE WHEN odid != 0 THEN odue ELSE due END, CAST(ivl AS INTEGER)
       FROM cards WHERE type != 0 AND queue != -1 ${after === undefined ? "" : "AND id > ?"}
       ORDER BY id LIMIT 8192`,
      after === undefined ? [] : [after],
    );
    for (const [, queue, due, interval] of rows) {
      const scheduled = Number(due);
      const day =
        scheduled > 1_000_000_000 ? Math.trunc((scheduled - cutoff) / 86400) : scheduled - today;
      load = Math.fround(load + Math.fround(1 / Math.fround(Math.max(1, Number(interval)))));
      if (day <= 0 && (queue === -2 || queue === -3)) continue;
      if (day < 0) haveBacklog = true;
      futureDue[day] = (futureDue[day] ?? 0) + 1;
    }
    if (rows.length < 8192) break;
    const last = Number(rows.at(-1)![0]);
    if (!Number.isSafeInteger(last)) throw Error("Card ID is outside the supported range.");
    after = last;
  }
  return { futureDue, haveBacklog, dailyLoad: Math.trunc(load) };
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
    const result = search ? await load() : collectionForecast(core, today, cutoff);
    // Do not combine rows from two snapshots if another writer committed.
    if (!search && core.query("PRAGMA data_version")[0][0] !== version) return load();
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
