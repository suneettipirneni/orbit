import type { RunAction } from "@orbit/react-hooks";
import { RetentionWorkload } from "./retention-workload";
import { useExitGuard } from "../../workspace/use-exit-guard";
import { useRetentionWorkload } from "./use-retention-workload";
import { UnusedPresetScope } from "./unused-preset-scope";
import { BatchOptimizationDialog } from "../batch-optimization/batch-dialog";
import { SubdeckScope } from "./subdeck-scope";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { TrainingFields } from "./training-fields";
import { RestorePresetDefaults } from "./restore-defaults";
import { RemovePreset } from "./remove-preset";
import { ParameterField } from "./parameter-field";
import { SimulationDialog } from "../simulation/simulation-dialog";
import { EvaluationField } from "./evaluation-field";
import { FsrsFields } from "./fsrs-fields";
import { OptimizationField } from "./optimization-field";
import { usePresetOptimization } from "./use-preset-optimization";
import { fsrsValues, type FsrsDraft } from "./fsrs-draft";
import { useReducer } from "react";
import { Copy, Pencil, Globe2, Layers2 } from "lucide-react";
import type { DeckPresets } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { FieldSet, Field, FieldLabel, FieldError } from "@orbit/ui/components/ui/field";
import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";
import { Separator } from "@orbit/ui/components/ui/separator";
import { request } from "../../../lib/api";
import { evaluateDraft, type Draft } from "./draft";
import { SettingsTabs } from "./settings-tabs";
interface State {
  selected: number;
  preserveAssignment: boolean;
  draft: Draft;
  scheduler: FsrsDraft;
  copy: string | null;
  rename: string | null;
  applyToChildren: boolean;
  error: string;
}
export function PresetForm({
  deckId,
  source,
  busy,
  runAction,
  close,
  saved,
}: {
  deckId: number;
  source: DeckPresets;
  busy: boolean;
  runAction: RunAction;
  close: () => void;
  saved: () => void;
}) {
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
  return (
    <>
      <div className="min-h-0 overflow-y-auto overscroll-contain -mx-1 px-1 pb-1">
        <FieldSet disabled={busy} className="grid min-w-0 gap-4">
          <Field className="min-w-0 gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor={naming ? "preset-name" : "study-preset"}>
                {copying
                  ? "New preset name"
                  : state.rename !== null
                    ? "Preset name"
                    : "Study preset"}
              </FieldLabel>
              {naming && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => patch({ copy: null, rename: null, error: "" })}
                >
                  {copying ? "Use existing preset" : "Cancel rename"}
                </Button>
              )}
            </div>
            {naming ? (
              <Input
                id="preset-name"
                autoFocus
                value={proposedName}
                aria-invalid={nameError}
                aria-describedby="preset-scope"
                onChange={(e) =>
                  patch({
                    ...(copying ? { copy: e.target.value } : { rename: e.target.value }),
                    error: "",
                  })
                }
              />
            ) : (
              <div className="flex min-w-0 items-center gap-2">
                <SelectField
                  id="study-preset"
                  size="default"
                  className="min-w-0 flex-1"
                  value={preset.id}
                  disabled={edited || busy}
                  aria-describedby="preset-scope"
                  onValueChange={(value) => {
                    fit.reset();
                    patch({
                      selected: Number(value),
                      preserveAssignment: false,
                      draft: {},
                      scheduler: {},
                      error: "",
                    });
                  }}
                  items={source.presets.map((p) => ({ label: p.name, value: p.id }))}
                />
                <ButtonGroup>
                  <Button
                    variant="secondary"
                    disabled={state.preserveAssignment}
                    onClick={() => {
                      fit.reset();
                      patch({ copy: preset.name + " copy", error: "" });
                    }}
                  >
                    <Copy />
                    Copy preset
                  </Button>
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label="Rename preset"
                    onClick={() => {
                      fit.reset();
                      patch({ rename: preset.name, error: "" });
                    }}
                  >
                    <Pencil />
                  </Button>
                </ButtonGroup>
              </div>
            )}
            {nameError && <FieldError>A preset already uses this name.</FieldError>}
            <p
              id="preset-scope"
              className="flex items-center gap-1.5 text-xs text-muted-foreground"
              role="status"
            >
              <Layers2 className="size-3.5 shrink-0" />
              {scope}
            </p>
          </Field>
          {reassigned && preset.decks === 0 && !naming && (
            <UnusedPresetScope
              preserveAssignment={state.preserveAssignment}
              disabled={busy || edited}
              change={(preserveAssignment) =>
                patch({
                  preserveAssignment,
                  applyToChildren: false,
                  scheduler: {},
                  error: "",
                })
              }
            />
          )}
          {!state.preserveAssignment && (
            <SubdeckScope
              names={source.subdecks}
              checked={state.applyToChildren}
              change={(applyToChildren) => patch({ applyToChildren, error: "" })}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <RestorePresetDefaults
              ticket={source.ticket}
              preset={preset}
              busy={busy}
              runAction={runAction}
              saved={saved}
              preserveAssignment={state.preserveAssignment}
              disabled={
                busy ||
                naming ||
                (reassigned && !state.preserveAssignment) ||
                edited ||
                state.applyToChildren
              }
            />
            <RemovePreset
              key={preset.id}
              ticket={source.ticket}
              preset={preset}
              presets={source.presets}
              busy={busy}
              runAction={runAction}
              saved={saved}
              preserveAssignment={state.preserveAssignment}
              disabled={
                busy ||
                naming ||
                (reassigned && !state.preserveAssignment) ||
                edited ||
                state.applyToChildren
              }
            />
          </div>
          <Separator />
          <SettingsTabs
            fsrs={values.enabled}
            invalidRetention={
              invalidRetention ||
              errors.has("fsrsParams6") ||
              errors.has("historicalRetention") ||
              errors.has("paramSearch") ||
              errors.has("ignoreRevlogsBeforeDate")
            }
            scheduler={
              <div className="grid gap-3">
                <FsrsFields
                  values={values}
                  presetOnly={state.preserveAssignment}
                  change={(delta) => {
                    if (delta.enabled === false || delta.healthCheck !== undefined) fit.reset();
                    patch({ scheduler: { ...state.scheduler, ...delta }, error: "" });
                  }}
                />
                {values.enabled && (
                  <>
                    <RetentionWorkload
                      state={workload.state}
                      cacheKey={workloadKey}
                      before={source.deckRetentionPercent ?? preset.retentionPercent}
                      after={Number(values.deck || values.shared)}
                      disabled={
                        busy ||
                        copying ||
                        reassigned ||
                        invalidRetention ||
                        errors.has("fsrsParams6")
                      }
                      estimate={() =>
                        workload.estimate(workloadKey, {
                          ticket: source.ticket,
                          presetId: preset.id,
                          ...(fit.id
                            ? { optimizationId: fit.id }
                            : { parameters: workloadParameters }),
                        })
                      }
                    />
                    <ParameterField
                      key={preset.id}
                      original={preset.settings}
                      draft={state.draft}
                      errors={errors}
                      fsrs={values.enabled}
                      staged={!!fit.id}
                      edit={(key, value) => {
                        fit.reset();
                        patch({ draft: { ...state.draft, [key]: value }, error: "" });
                      }}
                    />
                    <TrainingFields
                      original={preset.settings}
                      draft={state.draft}
                      errors={errors}
                      fsrs={values.enabled}
                      edit={(key, value) => {
                        fit.reset();
                        patch({ draft: { ...state.draft, [key]: value }, error: "" });
                      }}
                    />
                    <OptimizationField
                      daysSinceOptimization={source.daysSinceOptimization}
                      state={fit.state}
                      unavailable={
                        values.updates.fsrsHealthCheck !== undefined
                          ? "Save the accuracy-check setting before optimizing."
                          : copying || reassigned || trainingChanged
                            ? "Save preset and training changes before optimizing."
                            : errors.has("relearnSteps")
                              ? "Check the relearning steps in Learning."
                              : ""
                      }
                      optimize={() =>
                        fit.optimize({
                          ticket: source.ticket,
                          presetId: preset.id,
                          relearnSteps: changes.relearnSteps ?? preset.settings.relearnSteps,
                        })
                      }
                    />
                    <BatchOptimizationDialog
                      deckId={deckId}
                      disabled={busy || copying || reassigned || edited || !source.fsrs}
                      runAction={runAction}
                      saved={saved}
                    />
                    <SimulationDialog
                      source={source}
                      disabled={busy || copying || reassigned || edited}
                      runAction={runAction}
                    />
                    <EvaluationField
                      state={fit.evaluation}
                      disabled={busy || copying || reassigned || trainingChanged}
                      evaluate={() => fit.evaluate({ ticket: source.ticket, presetId: preset.id })}
                    />
                  </>
                )}
              </div>
            }
            original={preset.settings}
            draft={state.draft}
            errors={errors}
            edit={(key, value) => {
              if (key === "relearnSteps") fit.reset();
              patch({ draft: { ...state.draft, [key]: value }, error: "" });
            }}
          />
        </FieldSet>
        {state.error && (
          <FieldError className="mt-3" role="alert">
            {state.error}
          </FieldError>
        )}
      </div>
      <DialogFooter className="flex-row flex-wrap items-center justify-end gap-y-1">
        {values.updates.fsrs !== undefined && (
          <p className="flex basis-full items-center gap-1.5 text-control" role="status">
            <Globe2 aria-hidden="true" className="size-3.5 shrink-0" />
            <span>
              <strong>All decks</strong> will switch to {values.enabled ? "FSRS" : "SM-2"}.
            </span>
          </p>
        )}
        {edited && (
          <Button
            className="mr-auto"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              fit.reset();
              patch({ draft: {}, scheduler: {}, rename: null, applyToChildren: false, error: "" });
            }}
          >
            Reset
          </Button>
        )}
        {fit.state.phase === "running" || fit.evaluation.job || workload.state.job ? (
          <Button
            variant="outline"
            onClick={() => {
              void (workload.state.job ? workload.stop() : fit.stop()).catch((error: Error) =>
                patch({ error: error.message }),
              );
            }}
          >
            {workload.state.job
              ? "Stop estimate"
              : fit.evaluation.job
                ? "Stop evaluation"
                : "Stop optimization"}
          </Button>
        ) : (
          <Button variant="outline" disabled={busy} onClick={close}>
            Cancel
          </Button>
        )}
        <Button disabled={!canSave} action={() => save()}>
          {fit.state.phase === "running"
            ? "Optimizing…"
            : fit.evaluation.job
              ? "Evaluating…"
              : busy
                ? "Saving…"
                : copying
                  ? "Create and apply"
                  : reassigned && !state.preserveAssignment && !edited
                    ? "Use preset"
                    : "Save changes"}
        </Button>
      </DialogFooter>
    </>
  );
}
