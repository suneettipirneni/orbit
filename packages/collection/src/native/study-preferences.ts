import type { CoreCollection } from "@orbit/anki-core";
import type { Commands, StudyPreferences } from "@orbit/contracts";
import { validStudyPreferences } from "@orbit/contracts";

export function studyPreferenceCommands(core: CoreCollection, profile: string) {
  const read = () => core.invoke<{ scheduling: StudyPreferences }>("GetPreferences");
  function studyPreferences() {
    const { rollover, learnAheadSecs } = read().scheduling;
    return { rollover, learnAheadSecs };
  }
  function saveStudyPreferences(input: Commands["saveStudyPreferences"]["input"]) {
    if (
      input.profile !== profile ||
      !validStudyPreferences(input.settings) ||
      !validStudyPreferences(input.previous)
    )
      throw Error("Reopen study preferences for the active profile.");
    const prefs = read();
    for (const key of ["rollover", "learnAheadSecs"] as const) {
      if (input.previous[key] === input.settings[key]) continue;
      if (
        prefs.scheduling[key] !== input.previous[key] &&
        prefs.scheduling[key] !== input.settings[key]
      )
        throw Error("Study preferences changed. Reopen preferences to edit the current values.");
      prefs.scheduling[key] = input.settings[key];
    }
    core.invoke("SetPreferences", prefs);
    return null;
  }
  return { studyPreferences, saveStudyPreferences };
}
