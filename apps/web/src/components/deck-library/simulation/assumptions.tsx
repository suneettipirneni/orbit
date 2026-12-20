import type { SimulationOptions } from "@orbit/contracts";
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldDescription,
  FieldSet,
  FieldLegend,
} from "@orbit/ui/components/ui/field";
import { InputGroup, InputGroupInput, InputGroupAddon } from "@orbit/ui/components/ui/input-group";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
export type Draft = Record<Exclude<keyof SimulationOptions, "includeExisting">, string> & {
  includeExisting: boolean;
};
export function readAssumptions(draft: Draft): SimulationOptions {
  return {
    ...draft,
    days: Number(draft.days),
    additionalCards: Number(draft.additionalCards),
    newPerDay: Number(draft.newPerDay),
    reviewsPerDay: Number(draft.reviewsPerDay),
    retentionPercent: Number(draft.retentionPercent),
  };
}
const fields = [
  { key: "days", label: "Forecast length", min: 1, max: 3650, unit: "days" },
  { key: "additionalCards", label: "Additional new cards", min: 0, max: 1000000, unit: "cards" },
  { key: "newPerDay", label: "New cards per day", min: 0, max: 99999, unit: "cards" },
  { key: "reviewsPerDay", label: "Reviews per day", min: 0, max: 99999, unit: "cards" },
  { key: "retentionPercent", label: "Desired retention", min: 70, max: 99, unit: "%" },
] as const;
interface AssumptionsProps {
  /** Unsaved changes being edited. */
  draft: Draft;
  /** Reports the edited value to the owner. */
  change: (patch: Partial<Draft>) => void;
  /** Whether an operation is still in progress. */
  busy: boolean;
}

export function Assumptions({ draft, change, busy }: AssumptionsProps) {
  return (
    <FieldSet disabled={busy}>
      <FieldLegend>Assumptions</FieldLegend>
      <FieldGroup className="gap-4">
        {fields.map((field) => (
          <Field key={field.key}>
            <FieldLabel htmlFor={`simulation-${field.key}`}>{field.label}</FieldLabel>
            <InputGroup>
              <InputGroupInput
                id={`simulation-${field.key}`}
                type="number"
                required
                min={field.min}
                max={field.max}
                step={field.key === "retentionPercent" ? "0.01" : "1"}
                value={draft[field.key]}
                onChange={(event) => change({ [field.key]: event.target.value })}
              />
              <InputGroupAddon align="inline-end">{field.unit}</InputGroupAddon>
            </InputGroup>
          </Field>
        ))}
        <Field orientation="horizontal">
          <Checkbox
            id="simulation-existing"
            checked={draft.includeExisting}
            onCheckedChange={(checked) => change({ includeExisting: checked === true })}
          />
          <FieldLabel htmlFor="simulation-existing">Include existing deck cards</FieldLabel>
        </Field>
        <FieldDescription>
          Daily limits here are independent of deck settings. Includes subdecks; additional cards
          exist in this forecast only.
        </FieldDescription>
      </FieldGroup>
    </FieldSet>
  );
}
