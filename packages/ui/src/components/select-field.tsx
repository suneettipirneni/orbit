import { useValueAction, type ChangeProps } from "@orbit/react-hooks";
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
} & ChangeProps<string, "onValueChange">;

export function SelectField({
  items,
  leading,
  value,
  onValueChange,
  changeAction,
  disabled,
  size = "default",
  ...trigger
}: Props) {
  const { displayed, change, pending } = useValueAction(String(value), changeAction);
  const choices = items.map((item) => ({ ...item, value: String(item.value) }));
  return (
    <Select
      items={choices}
      value={displayed}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) (onValueChange ?? change)(next);
      }}
    >
      <SelectTrigger
        type="button"
        size={size}
        data-value={displayed}
        {...trigger}
        aria-busy={pending || trigger["aria-busy"]}
        data-pending={pending || undefined}
      >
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
