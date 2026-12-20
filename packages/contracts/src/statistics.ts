export type StatisticsDays = 7 | 30 | 365;
export type Ratings = [number, number, number, number];
export interface StudyDay {
  /** Calendar date for this study day. */
  date: string;
  /** Start time in milliseconds. */
  startMs: number;
  /** Number of answers recorded in the period. */
  answers: Ratings;
  /** Total time spent answering in this study day. */
  milliseconds: Ratings;
}
export interface StudyStatistics {
  /** Review activity grouped by study day. */
  history: StudyDay[];
  /** Cards in their initial learning steps. */
  learn: number;
  /** Cards learning again after a lapse. */
  relearn: number;
  /** Number of entries added during the period. */
  added: number;
  /** Policy used to keep historical copies. */
  retention: { young: [number, number]; mature: [number, number] };
  /** Scheduled counts for 30 days, or an empty array when includeForecast is false. */
  forecast: number[];
  /** Search expression restricting the report. */
  scopeQuery: string;
}

export interface GraphCardCounts {
  /** New cards included in the current scope. */
  newCards: number;
  /** Cards in their initial learning steps. */
  learn: number;
  /** Cards learning again after a lapse. */
  relearn: number;
  /** Review cards that have yet to mature. */
  young: number;
  /** Cards that have reached the mature interval. */
  mature: number;
  /** Whether the scheduler should exclude this card until resumed. */
  suspended: number;
  /** Cards hidden until the next study day. */
  buried: number;
}
export type Histogram = Record<string, number>;
interface DueForecast {
  /** Study days included in this view. */
  days: Histogram;
  /** Whether reviews from earlier days remain overdue. */
  haveBacklog: boolean;
  /** Estimated reviews per day. */
  dailyLoad: number;
  /** Include overdue cards in the displayed forecast. */
  showBacklog: boolean;
}
export interface CardDistributions {
  /** Card totals grouped by category. */
  cardCounts: { includingInactive: GraphCardCounts; excludingInactive: GraphCardCounts };
  /** Distribution of cards by review interval. */
  intervals: Histogram;
  /** Interval multiplier used by legacy scheduling. */
  ease: Histogram;
  /** FSRS estimate of how difficult the card is to remember. */
  difficulty: Histogram;
  /** FSRS memory stability in days. */
  stability: Histogram;
  /** Estimated probability of recalling the card. */
  retrievability: Histogram;
  /** Whether the FSRS scheduler is enabled. */
  fsrs: boolean;
  /** Plot inactive cards separately. */
  separateInactive: boolean;
}

export const hourlyPeriods = [7, 30, 90, 365, 0] as const;
export type HourlyPeriod = (typeof hourlyPeriods)[number];
export interface ReviewHour {
  /** Total number of matching items. */
  total: number;
  /** Number of successful recall attempts. */
  correct: number;
}

export interface StatisticsCommands {
  /** Request hourly reviews. */
  hourlyReviews: { input: { search: string; days: HourlyPeriod }; output: ReviewHour[] };
  /** Request distribution card search. */
  distributionCardSearch: {
    input: {
      search: string;
      metric: "ease" | "difficulty" | "retrievability";
      lower: number;
      upper?: number;
    };
    output: string;
  };
  /** Request card distributions. */
  cardDistributions: { input: { search: string }; output: CardDistributions };
  /** Request due forecast. */
  dueForecast: { input: { search: string }; output: DueForecast };
  /** Set forecast backlog. */
  setForecastBacklog: { input: { show: boolean }; output: null };
  /** Request forecast card search. */
  forecastCardSearch: { input: { search: string; lower: number; upper: number }; output: string };
  /** Set graph inactive preference. */
  setGraphInactivePreference: { input: { separate: boolean }; output: null };
  /** Request statistics cards. */
  statisticsCards: {
    input: { startMs: number; endMs: number; deckId?: number; rating?: number };
    output: string;
  };
  /** Request statistics. */
  statistics: {
    input: { days: StatisticsDays; deckId?: number; includeForecast?: boolean };
    output: StudyStatistics;
  };
}
