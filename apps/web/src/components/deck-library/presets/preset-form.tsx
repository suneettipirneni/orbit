import { RetentionWorkload } from "./retention-workload";
import { BatchOptimizationDialog } from "../batch-optimization/batch-dialog";
import { TrainingFields } from "./training-fields";
import { ParameterField } from "./parameter-field";
import { SimulationDialog } from "../simulation/simulation-dialog";
import { EvaluationField } from "./evaluation-field";
import { FsrsFields } from "./fsrs-fields";
import { OptimizationField } from "./optimization-field";
import { Globe2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { FieldSet, FieldError } from "@orbit/ui/components/ui/field";
import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import { Separator } from "@orbit/ui/components/ui/separator";
import { SettingsTabs } from "./settings-tabs";

import { usePresetForm, type PresetFormProps } from "./use-preset-form";
import { PresetAssignment } from "./preset-assignment";
export function PresetForm(props: PresetFormProps) {
  const { deckId, source, busy, runAction, close, saved } = props;
  const form = usePresetForm(props);
  const {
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
    reassigned,
    canSave,
    save,
  } = form;
  return (
    <>
      <div className="min-h-0 overflow-y-auto overscroll-contain -mx-1 px-1 pb-1">
        <FieldSet disabled={busy} className="grid min-w-0 gap-4">
          <PresetAssignment
            form={form}
            source={source}
            busy={busy}
            runAction={runAction}
            saved={saved}
          />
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
