import { type ReactNode, type ComponentProps } from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

interface Choice {
  label: string;
  value: string | number;
  disabled?: boolean;
}

type Props = Omit<ComponentProps<typeof SelectTrigger>, "children" | "value" | "onChange"> & {
  leading?: ReactNode;
  items: readonly Choice[];
  value: string | number;
  onValueChange: (value: string) => void;
};

export function SelectField({
  items,
  leading,
  value,
  onValueChange,
  disabled,
  size = "default",
  ...trigger
}: Props) {
  const choices = items.map((item) => ({ ...item, value: String(item.value) }));
  return (
    <Select
      items={choices}
      value={String(value)}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectTrigger type="button" size={size} data-value={value} {...trigger}>
        {leading}
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start" alignItemWithTrigger={false}>
        <SelectGroup>
          {choices.map((item) => (
            <SelectItem
              key={item.value}
              value={item.value}
              data-value={item.value}
              disabled={item.disabled}
            >
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
