import {
  validRetentionPercent,
  type DeckPresets,
  type StudyPreset,
  type PresetChange,
} from "@orbit/contracts";

export interface FsrsDraft {
  /** Whether this behavior is active. */
  enabled?: boolean;
  /** Apply scheduling changes from filtered study. */
  reschedule?: boolean;
  /** Whether to run the scheduler health check. */
  healthCheck?: boolean;
  /** Scheduling preset associated with this deck. */
  preset?: string;
  /** Deck name or path in the collection. */
  deck?: string;
}
function validPercentText(text: string) {
  return /^\d+(?:\.\d*)?$/.test(text.trim()) && validRetentionPercent(Number(text));
}
export function fsrsValues(source: DeckPresets, preset: StudyPreset, draft: FsrsDraft) {
  const enabled = draft.enabled ?? source.fsrs;
  const healthCheck = draft.healthCheck ?? source.fsrsHealthCheck;
  const shared = draft.preset ?? String(preset.retentionPercent);
  const deck =
    draft.deck ?? (source.deckRetentionPercent === null ? "" : String(source.deckRetentionPercent));
  const presetInvalid = enabled && !validPercentText(shared);
  const deckInvalid = enabled && deck !== "" && !validPercentText(deck);
  const updates: Pick<
    PresetChange,
    "fsrs" | "fsrsHealthCheck" | "fsrsReschedule" | "retentionPercent" | "deckRetentionPercent"
  > = {};
  if (enabled && draft.reschedule) updates.fsrsReschedule = true;
  if (enabled && healthCheck !== source.fsrsHealthCheck) updates.fsrsHealthCheck = healthCheck;
  if (enabled !== source.fsrs) updates.fsrs = enabled;
  if (enabled && !presetInvalid && Number(shared) !== preset.retentionPercent)
    updates.retentionPercent = Number(shared);
  const override = deck === "" ? null : Number(deck);
  if (enabled && !deckInvalid && override !== source.deckRetentionPercent)
    updates.deckRetentionPercent = override;
  return {
    enabled,
    healthCheck,
    reschedule: draft.reschedule ?? false,
    shared,
    deck,
    presetInvalid,
    deckInvalid,
    updates,
  };
}
