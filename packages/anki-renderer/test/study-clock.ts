import type { CoreCollection } from "@orbit/anki-core";

// A learning step that runs past rollover is a day interval. Keep these
// disposable collections near midday so the tests exercise minute steps
// regardless of when the test runner starts.
export function setMidStudyDay(core: CoreCollection) {
  const prefs = core.invoke<{ scheduling: { rollover: number } }>("GetPreferences");
  prefs.scheduling.rollover = (new Date().getHours() + 12) % 24;
  core.invoke("SetPreferences", prefs);
}
