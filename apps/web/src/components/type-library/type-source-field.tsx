import { stockNoteTypes, isStockNoteType, type CatalogType } from "@orbit/contracts";
import { LabeledField } from "@orbit/ui/components/labeled-field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@orbit/ui/components/ui/select";

interface TypeSourceFieldProps {
  /** Supported note types in the current scope. */
  types: CatalogType[];
  /** Current value presented by the control. */
  value: string;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports the edited value to the owner. */
  change: (value: string) => void;
}

export function TypeSourceField({ types, value, disabled, change }: TypeSourceFieldProps) {
  const groups = [
    {
      title: "Built-in",
      items: Object.entries(stockNoteTypes).map(([value, label]) => ({ value, label })),
    },
    { title: "From collection", items: types.map((t) => ({ value: String(t.id), label: t.name })) },
  ];
  return (
    <LabeledField label="Start from">
      {(id) => (
        <Select
          value={value}
          disabled={disabled}
          items={groups.flatMap((g) => g.items)}
          onValueChange={(v) => {
            if (v !== null) change(v);
          }}
        >
          <SelectTrigger id={id} className="w-full" type="button">
            <span className="text-muted-foreground">
              {isStockNoteType(value) ? "Built-in" : "From collection"} ·
            </span>
            <SelectValue className="flex-1 text-left" />
          </SelectTrigger>
          <SelectContent align="start" alignItemWithTrigger={false}>
            {groups
              .filter((g) => g.items.length)
              .map((g, i) => (
                <SelectGroup key={g.title}>
                  {i > 0 && <SelectSeparator />}
                  <SelectLabel>{g.title}</SelectLabel>
                  {g.items.map((item) => (
                    <SelectItem key={item.value} value={item.value} data-value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
          </SelectContent>
        </Select>
      )}
    </LabeledField>
  );
}
