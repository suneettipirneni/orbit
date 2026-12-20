import type { RunAction } from "@orbit/react-hooks";
import { useExitGuard } from "../../workspace/use-exit-guard";
import { useRetentionWorkload } from "./use-retention-workload";
import { usePresetOptimization } from "./use-preset-optimization";
import { fsrsValues, type FsrsDraft } from "./fsrs-draft";
import { useReducer } from "react";
import type { DeckPresets } from "@orbit/contracts";
import { request } from "../../../lib/api";
import { evaluateDraft, type Draft } from "./draft";

export interface PresetFormProps {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Original preset form input before local changes. */
  source: DeckPresets;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}
interface State {
  /** Current selection in the use preset form. */
  selected: number;
  /** Keep the existing deck-to-preset assignment. */
  preserveAssignment: boolean;
  /** Unsaved changes being edited. */
  draft: Draft;
  /** Scheduler settings for the current preset. */
  scheduler: FsrsDraft;
  /** Text available to copy. */
  copy: string | null;
  /** Proposed replacement name. */
  rename: string | null;
  /** Propagate the preset to descendant decks. */
  applyToChildren: boolean;
  /** Failure to report for the current operation. */
  error: string;
}
export function usePresetForm({ source, busy, runAction, saved }: PresetFormProps) {
  const [state, patch] = useReducer(
    (state: State, patch: Partial<State>) => ({ ...state, ...patch }),
    {
      selected: source.assigned,
      preserveAssignment: false,
      scheduler: {},
      draft: {},
      copy: null,
      rename: null,
      applyToChildren: false,
      error: "",
    },
  );
  const preset = source.presets.find((p) => p.id === state.selected)!;
  const fit = usePresetOptimization(runAction);
  const workload = useRetentionWorkload(runAction);
  const values = fsrsValues(source, preset, state.scheduler);
  const { changes, errors } = evaluateDraft(preset.settings, state.draft, values.enabled);
  const invalidRetention = values.presetInvalid || values.deckInvalid;
  const workloadParameters = changes.fsrsParams6 ?? preset.settings.fsrsParams6;
  const workloadKey = JSON.stringify([preset.id, workloadParameters, fit.id]);
  const sharedEdit =
    (state.rename !== null && state.rename.trim() !== preset.name) ||
    !!fit.id ||
    Object.keys(changes).length > 0 ||
    errors.size > 0 ||
    values.updates.retentionPercent !== undefined;
  const edited = sharedEdit || invalidRetention || Object.keys(values.updates).length > 0;
  const trainingChanged = ["fsrsParams6", "paramSearch", "ignoreRevlogsBeforeDate"].some(
    (key) =>
      Object.hasOwn(changes, key) || errors.has(key as "paramSearch" | "ignoreRevlogsBeforeDate"),
  );
  const copying = state.copy !== null;
  const naming = copying || state.rename !== null;
  const proposedName = state.copy ?? state.rename ?? "";
  const reassigned = preset.id !== source.assigned;
  useExitGuard(
    "Deck options",
    edited || copying || (reassigned && !state.preserveAssignment) || state.applyToChildren,
    busy,
  );
  const count = preset.decks + (reassigned && !state.preserveAssignment ? 1 : 0);
  const nameError =
    naming &&
    source.presets.some(
      (p) =>
        (copying || p.id !== preset.id) &&
        p.name.toLocaleLowerCase() === proposedName.trim().toLocaleLowerCase(),
    );
  const canSave =
    !busy &&
    !errors.size &&
    !invalidRetention &&
    !nameError &&
    (!naming || !!proposedName.trim()) &&
    (edited || copying || (reassigned && !state.preserveAssignment) || state.applyToChildren);
  async function save() {
    if (!canSave) return;
    return runAction(async (signal) => {
      patch({ error: "" });
      try {
        await request(
          "saveDeckPreset",
          {
            ticket: source.ticket,
            presetId: preset.id,
            changes,
            ...(state.preserveAssignment
              ? { preserveAssignment: true }
              : { applyToChildren: state.applyToChildren }),
            optimizationId: fit.id,
            ...values.updates,
            ...(state.copy !== null ? { copyName: state.copy.trim() } : {}),
            ...(state.rename !== null ? { rename: state.rename.trim() } : {}),
          },
          signal,
        );
        saved();
      } catch (error) {
        patch({ error: (error as Error).message });
      }
    });
  }
  const scope = state.preserveAssignment
    ? "Unused preset · no deck assignments will change."
    : copying
      ? `Copy of ${preset.name} for ${source.deckName}`
      : sharedEdit && state.applyToChildren
        ? "Changes apply to all decks using this preset, including the selected subdecks."
        : sharedEdit
          ? `Preset changes apply to ${count} ${count === 1 ? "deck" : "decks"}.`
          : reassigned
            ? "This deck will switch to the selected preset."
            : `Used by ${preset.decks} ${preset.decks === 1 ? "deck" : "decks"}`;
  return {
    state,
    patch,
    preset,
    fit,
    workload,
    values,
    changes,
    errors,
    invalidRetention,
    workloadParameters,
    workloadKey,
    edited,
    trainingChanged,
    copying,
    naming,
    proposedName,
    reassigned,
    nameError,
    canSave,
    save,
    scope,
  };
}
