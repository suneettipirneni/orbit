import { useId } from "react";
import { Field, FieldLabel, FieldSet, FieldLegend } from "@orbit/ui/components/ui/field";
import { SelectField } from "@orbit/ui/components/select-field";

interface Props {
  /** Heading shown to the user. */
  title: string;
  /** Label identifying the destination value. */
  targetLabel: string;
  /** Label identifying the source value. */
  sourceLabel: string;
  /** Available destinations for this operation. */
  targets: string[];
  /** Available sources for the mapping. */
  sources: string[];
  /** Values in display order. */
  values: number[];
  /** Content to show when there are no matching items. */
  empty: string;
  /** Reports the edited value to the owner. */
  change: (values: number[]) => void;
}
export function MappingGroup({
  title,
  targetLabel,
  sourceLabel,
  targets,
  sources,
  values,
  empty,
  change,
}: Props) {
  const fieldId = useId();
  function assign(index: number, value: number) {
    const next = [...values];
    const previous = next.indexOf(value);
    if (value >= 0 && previous !== -1) next[previous] = next[index];
    next[index] = value;
    change(next);
  }
  return (
    <FieldSet className="type-mapping">
      <FieldLegend>{title}</FieldLegend>
      <div className="mapping-head" aria-hidden="true">
        <span>{targetLabel}</span>
        <span>{sourceLabel}</span>
      </div>
      {targets.map((name, index) => (
        <Field key={index} orientation="horizontal" className="mapping-row grid">
          <FieldLabel htmlFor={fieldId + index} className="min-w-0 wrap-anywhere">
            {name}
          </FieldLabel>
          <SelectField
            id={fieldId + index}
            className="w-full min-w-0"
            size="sm"
            aria-label={name + " — " + sourceLabel}
            value={values[index]}
            onValueChange={(selectionValue) => assign(index, Number(selectionValue))}
            items={[
              { label: empty, value: -1 },
              ...(sources.map((source, i) => ({ label: source, value: i })) ?? []),
            ]}
          />
        </Field>
      ))}
    </FieldSet>
  );
}
