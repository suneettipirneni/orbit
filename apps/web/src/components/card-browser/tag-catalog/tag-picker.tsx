import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@orbit/ui/components/ui/combobox";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";

export function TagPicker({
  names,
  value,
  change,
  disabled,
}: {
  names: string[];
  value: string | null;
  change: (name: string | null) => void;
  disabled: boolean;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="collection-tag-picker">Tag</FieldLabel>
      <Combobox
        items={names}
        limit={80}
        value={value}
        onValueChange={change}
        openOnInputClick
        disabled={disabled}
      >
        <ComboboxInput id="collection-tag-picker" placeholder="Find a tag…" showClear={!!value} />
        <ComboboxContent>
          <ComboboxEmpty>No matching tags</ComboboxEmpty>
          <ComboboxList>
            {(name: string) => (
              <ComboboxItem key={name} value={name}>
                <span className="truncate" title={name}>
                  {name}
                </span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  );
}
