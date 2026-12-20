import { UnusedPresetScope } from "./unused-preset-scope";
import { SubdeckScope } from "./subdeck-scope";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { RestorePresetDefaults } from "./restore-defaults";
import { RemovePreset } from "./remove-preset";
import { Copy, Pencil, Layers2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { Field, FieldLabel, FieldError } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";

import type { usePresetForm, PresetFormProps } from "./use-preset-form";
export function PresetAssignment({
  form,
  source,
  busy,
  runAction,
  saved,
}: Pick<PresetFormProps, "source" | "busy" | "runAction" | "saved"> & {
  form: ReturnType<typeof usePresetForm>;
}) {
  const {
    state,
    patch,
    preset,
    fit,
    edited,
    copying,
    naming,
    proposedName,
    reassigned,
    nameError,
    scope,
  } = form;
  return (
    <>
      {" "}
      <Field className="min-w-0 gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor={naming ? "preset-name" : "study-preset"}>
            {copying ? "New preset name" : state.rename !== null ? "Preset name" : "Study preset"}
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
    </>
  );
}
