import type { DeckPackageOptions } from "@orbit/contracts";
import { SelectField } from "@orbit/ui/components/select-field";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Field, FieldLabel, FieldSet } from "@orbit/ui/components/ui/field";

const updateChoices = [
  { value: 0, label: "If newer" },
  { value: 1, label: "Always" },
  { value: 2, label: "Never" },
];
const toggles = [
  ["with_scheduling", "Include scheduling"],
  ["with_deck_configs", "Include deck presets"],
  ["merge_notetypes", "Merge note types"],
] as const;

interface DeckPackageFieldsProps {
  /** Settings that control this operation. */
  options: DeckPackageOptions;
  /** Reports the edited value to the owner. */
  change: (next: DeckPackageOptions) => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}

export function DeckPackageFields({ options, change, disabled }: DeckPackageFieldsProps) {
  return (
    <FieldSet disabled={disabled} className="gap-2">
      {toggles.map(([key, label]) => (
        <Field key={key} orientation="horizontal">
          <Checkbox
            id={key}
            checked={options[key]}
            disabled={disabled}
            onCheckedChange={(checked) => change({ ...options, [key]: checked })}
          />
          <FieldLabel htmlFor={key}>{label}</FieldLabel>
        </Field>
      ))}
      {(
        [
          ["update_notes", "Update notes"],
          ["update_notetypes", "Update note types"],
        ] as const
      ).map(([key, label]) => (
        <Field key={key} orientation="horizontal">
          <FieldLabel htmlFor={key} className="flex-1">
            {label}
          </FieldLabel>
          <SelectField
            id={key}
            value={options[key]}
            disabled={disabled}
            items={updateChoices}
            onValueChange={(v) => change({ ...options, [key]: Number(v) })}
          />
        </Field>
      ))}
    </FieldSet>
  );
}
