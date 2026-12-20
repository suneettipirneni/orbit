import { homeSnapshots } from "./snapshot.ts";
import type { DeckArt } from "@orbit/contracts";
import { defineTable, defineView, type LiveQuery } from "@orbit/sync-client";
import type { TableName } from "../topics.generated.ts";
import { withCovers, type Deck } from "./decks.ts";
import { reviewDay, studyBoundaries, type Day, type ReviewTotals } from "./study-day.ts";

export type Preferences = {
  orbitDeckCovers: Record<string, DeckArt>;
  savedFilters: Record<string, string>;
  flagLabels: Record<string, string>;
};

export type Home = {
  decks: Deck[];
  days: Day[];
  forecast: number[];
  savedSearches: Record<string, string>;
  flagLabels: Record<string, string>;
};

// The database groups rows before crossing the bridge. A collection of
// 100,000 cards still sends at most seven daily counts and seven totals.
export interface HomeReads {
  /** Reads the deck list for the home screen. */
  decks(): Promise<Deck[]>;
  /** Loads the current profile preferences. */
  preferences(): Promise<Preferences>;
  /** Reads the study day and its cutoff. */
  timing(): Promise<{ today: number; cutoff: number }>;
  /** Loads review totals for the requested period. */
  reviews(boundaries: number[]): Promise<ReviewTotals[]>;
  /** Reads upcoming review counts by day. */
  forecast(today: number, cutoff: number): Promise<[number, number][]>;
}

// The scheduler can read other tables while calculating the deck tree.
// Its internal reads are opaque to JS. The collection topic also covers
// full replacements and hosts without a per-table notification channel.
const schedulerTables = ["decks", "cards", "deck_config", "config"] satisfies TableName[];

export function homeQuery(db: HomeReads): LiveQuery<Home | null> {
  // History and forecast start together. Share only the in-flight clock
  // read so they agree across midnight and a later refresh sees rollover.
  let pending: ReturnType<HomeReads["timing"]> | undefined;
  function timing() {
    return (pending ??= db.timing().finally(() => {
      pending = undefined;
    }));
  }
  const scheduler = { dependencies: ["collection", ...schedulerTables], load: () => db.decks() };
  const preferences = {
    dependencies: ["config", "library"] satisfies TableName[],
    load: () => db.preferences(),
  };
  const history = defineTable({
    name: "revlog" satisfies TableName,
    primaryKey: "date",
    async read() {
      const { cutoff } = await timing();
      const boundaries = studyBoundaries(cutoff, 7);
      const totals = await db.reviews(boundaries);
      return totals.map((day, i) => reviewDay(boundaries[i], day));
    },
  }).orderBy("date");
  const forecast = defineTable({
    name: "cards" satisfies TableName,
    primaryKey: "day",
    async read() {
      const { today, cutoff } = await timing();
      return (await db.forecast(today, cutoff)).map(([day, count]) => ({ day, count }));
    },
  })
    .where("day", ">=", 0)
    .where("day", "<", 7);

  const snapshot = homeSnapshots();
  return {
    ...defineView("home", [scheduler, preferences, history, forecast], (...inputs) =>
      snapshot(assembleHome(...inputs)),
    ),
    initialErrorValue: null,
  };
}

function assembleHome(
  tree: Deck[],
  prefs: Preferences,
  history: readonly Day[],
  scheduled: readonly { day: number; count: number }[],
): Home {
  const forecast = Array<number>(7).fill(0);
  for (const row of scheduled) forecast[row.day] = row.count;
  return {
    decks: withCovers(tree, prefs.orbitDeckCovers),
    savedSearches: prefs.savedFilters,
    flagLabels: prefs.flagLabels,
    days: [...history],
    forecast,
  };
}
