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
  /** Human-readable text identifying this control. */
  label: string;
  /** Value associated with this choice. */
  value: string | number;
  /** Prevents interaction while keeping the control visible. */
  disabled?: boolean;
}

interface Props extends Omit<
  ComponentProps<typeof SelectTrigger>,
  "children" | "value" | "onChange"
> {
  /** Content shown before the main controls. */
  leading?: ReactNode;
  /** Items included in this select field. */
  items: readonly Choice[];
  /** Current value presented by the control. */
  value: string | number;
}

export function SelectField({
  items,
  leading,
  value,
  onValueChange,
  changeAction,
  disabled,
  size = "default",
  ...trigger
}: Props & ChangeProps<string, "onValueChange">) {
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
