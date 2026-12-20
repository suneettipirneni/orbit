import { Switch } from "@orbit/ui/components/ui/switch";
import {
  Field,
  FieldLabel,
  FieldTitle,
  FieldContent,
  FieldDescription,
  FieldError,
} from "@orbit/ui/components/ui/field";
import { InputGroup, InputGroupInput, InputGroupAddon } from "@orbit/ui/components/ui/input-group";
import type { FsrsDraft, fsrsValues } from "./fsrs-draft";

interface RetentionFieldProps {
  /** Identifier for this retention field. */
  id: string;
  /** Human-readable text identifying this control. */
  label: string;
  /** Current value presented by the control. */
  value: string;
  /** Hint shown while the input is empty. */
  placeholder?: string;
  /** Whether the current input fails validation. */
  invalid: boolean;
  /** Reports the edited value to the owner. */
  change: (v: string) => void;
}

export function RetentionField({
  id,
  label,
  value,
  placeholder,
  invalid,
  change,
}: RetentionFieldProps) {
  const advice =
    !invalid && value.trim() !== "" && Number(value) < 80
      ? "Below 80% retention can produce very long intervals and more forgotten cards."
      : !invalid && Number(value) > 95
        ? "Above 95% retention can produce very short intervals and a heavy review workload."
        : undefined;
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={id}
          inputMode="decimal"
          value={value}
          placeholder={placeholder}
          aria-invalid={invalid}
          aria-describedby={
            invalid ? id + "-error" : advice ? id + "-advice retention-help" : "retention-help"
          }
          onChange={(e) => change(e.target.value)}
        />
        <InputGroupAddon align="inline-end">%</InputGroupAddon>
      </InputGroup>
      {invalid && <FieldError id={id + "-error"}>Enter 70–99%.</FieldError>}
      {advice && <FieldDescription id={id + "-advice"}>{advice}</FieldDescription>}
    </Field>
  );
}
interface FsrsFieldsProps {
  /** Values in display order. */
  values: ReturnType<typeof fsrsValues>;
  /** Reports the edited value to the owner. */
  change: (draft: FsrsDraft) => void;
  /** Limit the editor to preset settings. */
  presetOnly?: boolean;
}

export function FsrsFields({ values, change, presetOnly = false }: FsrsFieldsProps) {
  return (
    <div className="grid gap-4">
      {presetOnly && !values.enabled && (
        <FieldDescription>
          FSRS is off for this collection. Enable it from an assigned preset to configure retention
          and parameters. Learning and review settings are available in the other sections.
        </FieldDescription>
      )}
      {!presetOnly && (
        <FieldLabel htmlFor="fsrs-enabled">
          <Field orientation="horizontal" className="pr-3">
            <FieldContent>
              <FieldTitle id="fsrs-title">Use FSRS</FieldTitle>
              <FieldDescription id="scheduler-scope">
                Use your review history to schedule cards across all decks.
              </FieldDescription>
            </FieldContent>
            <Switch
              id="fsrs-enabled"
              aria-labelledby="fsrs-title"
              aria-describedby="scheduler-scope"
              checked={values.enabled}
              onCheckedChange={(enabled) => change({ enabled })}
            />
          </Field>
        </FieldLabel>
      )}
      {values.enabled && (
        <div className="grid gap-x-4 gap-y-3 min-[480px]:grid-cols-2">
          <RetentionField
            id="preset-retention"
            label="Preset retention"
            value={values.shared}
            invalid={values.presetInvalid}
            change={(preset) => change({ preset })}
          />
          {!presetOnly && (
            <RetentionField
              id="deck-retention"
              label="This deck only"
              value={values.deck}
              placeholder={
                values.presetInvalid ? "Use preset" : "Use preset (" + values.shared + "%)"
              }
              invalid={values.deckInvalid}
              change={(deck) => change({ deck })}
            />
          )}
          <p
            id="retention-help"
            className="col-span-full text-xs leading-relaxed text-muted-foreground"
          >
            Higher retention schedules more reviews.{" "}
            {!presetOnly && "Clear the deck override to use the preset."}
          </p>
          {!presetOnly && (
            <>
              <Field orientation="horizontal" className="col-span-full pr-3">
                <FieldContent>
                  <FieldLabel htmlFor="fsrs-reschedule">Reschedule cards on change</FieldLabel>
                  <FieldDescription id="reschedule-help">
                    Apply changed retention, parameters or Easy Days to existing schedules when
                    saving. Affects decks using the changed settings; enabling FSRS affects all
                    decks. May create a large review backlog. Leave off to update cards as you
                    review them.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id="fsrs-reschedule"
                  aria-describedby="reschedule-help"
                  checked={values.reschedule}
                  onCheckedChange={(reschedule) => change({ reschedule })}
                />
              </Field>
              <Field orientation="horizontal" className="col-span-full pr-3">
                <FieldContent>
                  <FieldLabel htmlFor="fsrs-health-check">Check optimizer accuracy</FieldLabel>
                  <FieldDescription id="health-check-help">
                    Run Anki’s additional fit check when optimizing any preset. Applies to all decks
                    and takes longer. Save this setting before optimizing.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id="fsrs-health-check"
                  aria-describedby="health-check-help"
                  checked={values.healthCheck}
                  onCheckedChange={(healthCheck) => change({ healthCheck })}
                />
              </Field>
            </>
          )}
        </div>
      )}
    </div>
  );
}
