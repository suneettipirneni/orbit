import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import type { TypeChangeScope } from "@orbit/contracts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@orbit/ui/components/ui/select";

interface TypeDestinationProps {
  /** Supported note types in the current scope. */
  types: TypeChangeScope["types"];
  /** Current value presented by the control. */
  value: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports the edited value to the owner. */
  change: (id: number) => void;
}

export function TypeDestination({ types, value, disabled, change }: TypeDestinationProps) {
  const items = types.map((type) => ({ value: type.id, label: type.name }));
  return (
    <Field className="type-destination gap-1">
      <FieldLabel htmlFor="destination-type">New type</FieldLabel>
      <Select
        items={items}
        value={value || null}
        onValueChange={(id) => {
          if (id !== null) change(id);
        }}
        disabled={disabled}
      >
        <SelectTrigger
          id="destination-type"
          size="sm"
          className="w-full whitespace-normal data-[size=sm]:h-auto data-[size=sm]:min-h-7 py-1"
        >
          <SelectValue placeholder="Choose note type…" className="min-w-0 wrap-anywhere" />
        </SelectTrigger>
        <SelectContent align="start" alignItemWithTrigger={false}>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
