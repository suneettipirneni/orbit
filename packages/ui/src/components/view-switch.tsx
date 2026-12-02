import type { ComponentProps, ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

type Choice = string | number | boolean;

export function ViewSwitch<T extends Choice>({
  label,
  value,
  options,
  onChange,
  className,
  size = "sm",
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode; name?: string }[];
  onChange: (value: T) => void;
  className?: string;
  size?: ComponentProps<typeof ToggleGroup>["size"];
}) {
  return (
    <ToggleGroup
      size={size}
      spacing={1}
      className={className}
      value={[String(value)]}
      aria-label={label}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={String(option.value)}
          aria-label={option.name}
          value={String(option.value)}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
