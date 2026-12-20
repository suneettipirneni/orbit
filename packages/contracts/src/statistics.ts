export type StatisticsDays = 7 | 30 | 365;
export type Ratings = [number, number, number, number];
export interface StudyDay {
  date: string;
  startMs: number;
  answers: Ratings;
  milliseconds: Ratings;
}
export interface StudyStatistics {
  history: StudyDay[];
  learn: number;
  relearn: number;
  added: number;
  retention: { young: [number, number]; mature: [number, number] };
  /** Scheduled counts for 30 days, or an empty array when includeForecast is false. */
  forecast: number[];
  scopeQuery: string;
}

export interface GraphCardCounts {
  newCards: number;
  learn: number;
  relearn: number;
  young: number;
  mature: number;
  suspended: number;
  buried: number;
}
export type Histogram = Record<string, number>;
interface DueForecast {
  days: Histogram;
  haveBacklog: boolean;
  dailyLoad: number;
  showBacklog: boolean;
}
export interface CardDistributions {
  cardCounts: { includingInactive: GraphCardCounts; excludingInactive: GraphCardCounts };
  intervals: Histogram;
  ease: Histogram;
  difficulty: Histogram;
  stability: Histogram;
  retrievability: Histogram;
  fsrs: boolean;
  separateInactive: boolean;
}

export const hourlyPeriods = [7, 30, 90, 365, 0] as const;
export type HourlyPeriod = (typeof hourlyPeriods)[number];
export interface ReviewHour {
  total: number;
  correct: number;
}

export interface StatisticsCommands {
  hourlyReviews: { input: { search: string; days: HourlyPeriod }; output: ReviewHour[] };
  distributionCardSearch: {
    input: {
      search: string;
      metric: "ease" | "difficulty" | "retrievability";
      lower: number;
      upper?: number;
    };
    output: string;
  };
  cardDistributions: { input: { search: string }; output: CardDistributions };
  dueForecast: { input: { search: string }; output: DueForecast };
  setForecastBacklog: { input: { show: boolean }; output: null };
  forecastCardSearch: { input: { search: string; lower: number; upper: number }; output: string };
  setGraphInactivePreference: { input: { separate: boolean }; output: null };
  statisticsCards: {
    input: { startMs: number; endMs: number; deckId?: number; rating?: number };
    output: string;
  };
  statistics: {
    input: { days: StatisticsDays; deckId?: number; includeForecast?: boolean };
    output: StudyStatistics;
  };
}
