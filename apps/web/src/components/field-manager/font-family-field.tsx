import { useId } from "react";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@orbit/ui/components/ui/combobox";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";

const families = ["Arial", "Inter", "Helvetica", "Georgia", "Times New Roman", "Menlo"];

interface FontFamilyFieldProps {
  /** Current value presented by the control. */
  value: string;
  /** Reports the edited value to the owner. */
  change: (value: string) => void;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
}

export function FontFamilyField({ value, change, disabled }: FontFamilyFieldProps) {
  const id = useId();
  return (
    <Field className="min-w-0">
      <FieldLabel htmlFor={id}>Font family</FieldLabel>
      <Combobox
        items={families}
        inputValue={value}
        value={families.includes(value) ? value : null}
        disabled={disabled}
        onInputValueChange={(name, details) => {
          if (details.reason === "input-change") change(name);
        }}
        onValueChange={(name) => {
          if (name !== null) change(name);
        }}
      >
        <ComboboxInput id={id} />
        <ComboboxContent>
          <ComboboxEmpty>Use the typed font family</ComboboxEmpty>
          <ComboboxList>
            {(font: string) => (
              <ComboboxItem key={font} value={font}>
                {font}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  );
}
