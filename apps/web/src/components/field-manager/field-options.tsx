import { LabeledField } from "@orbit/ui/components/labeled-field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { SelectField } from "@orbit/ui/components/select-field";
import { RadioGroup, RadioGroupItem } from "@orbit/ui/components/ui/radio-group";
import type { SchemaField } from "@orbit/contracts";
import { FontFamilyField } from "./font-family-field";
interface FieldOptionsProps {
  /** Field to display or modify. */
  field: SchemaField;
  /** Whether ordering is currently changing. */
  sorting: boolean;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Changes the ordering of the result rows. */
  sort: () => void;
  /** Applies changes to the current state. */
  update: (p: Partial<SchemaField>) => void;
}

export function FieldOptions({ field, sorting, disabled, sort, update }: FieldOptionsProps) {
  return (
    <section className="field-options">
      <header>
        <h3>Field settings</h3>
        <small>{field.name}</small>
      </header>
      <LabeledField label="Name" className="full">
        {(id) => (
          <Input
            id={id}
            aria-label="Field name"
            value={field.name}
            onChange={(e) => update({ name: e.target.value })}
          />
        )}
      </LabeledField>
      <FontFamilyField disabled={disabled} value={field.font} change={(font) => update({ font })} />
      <LabeledField label="Size (px)">
        {(id) => (
          <Input
            id={id}
            type="number"
            min={1}
            max={999}
            value={field.size || ""}
            onChange={(e) => update({ size: Number(e.target.value) })}
          />
        )}
      </LabeledField>
      <LabeledField label="Direction">
        {(id) => (
          <SelectField
            size="default"
            id={id}
            value={field.rtl ? "rtl" : "ltr"}
            onValueChange={(selectionValue) => update({ rtl: selectionValue === "rtl" })}
            items={[
              { label: "Left to right", value: "ltr" },
              { label: "Right to left", value: "rtl" },
            ]}
          />
        )}
      </LabeledField>
      <RadioGroup
        className="self-end pb-2"
        disabled={disabled}
        aria-label="Browser sorting"
        name="schema-sort"
        value={sorting ? "sort" : null}
        onValueChange={sort}
      >
        <Field orientation="horizontal">
          <RadioGroupItem id="sort-field" value="sort" />
          <FieldLabel htmlFor="sort-field">Sort field</FieldLabel>
        </Field>
      </RadioGroup>
      <LabeledField label="Description" className="full">
        {(id) => (
          <Input
            id={id}
            value={field.description}
            onChange={(e) => update({ description: e.target.value })}
          />
        )}
      </LabeledField>
      {(
        [
          ["sticky", "Remember last input"],
          ["collapsed", "Initially collapsed"],
          ["plainText", "Open as HTML source"],
          ["excludeFromSearch", "Exclude from unqualified search"],
        ] as const
      ).map(([key, label]) => (
        <Field orientation="horizontal" key={key}>
          <Checkbox
            id={"schema-" + key}
            checked={field[key]}
            onCheckedChange={(checked) => update({ [key]: checked })}
          />
          <FieldLabel htmlFor={"schema-" + key}>{label}</FieldLabel>
        </Field>
      ))}
    </section>
  );
}
