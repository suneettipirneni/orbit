export interface StudyPreferences {
  /** Local hour when a new study day begins. */
  rollover: number;
  /** Seconds ahead to include upcoming learning steps. */
  learnAheadSecs: number;
}

export function validStudyPreferences(value: unknown): value is StudyPreferences {
  if (!value || typeof value !== "object") return false;
  const { rollover, learnAheadSecs } = value as StudyPreferences;
  return (
    Number.isInteger(rollover) &&
    rollover >= 0 &&
    rollover < 24 &&
    Number.isInteger(learnAheadSecs) &&
    learnAheadSecs >= 0 &&
    learnAheadSecs <= 86400
  );
}
