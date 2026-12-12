import type { ComponentProps, ReactNode } from "react";
import { useSelectionTrack } from "../hooks/use-selection-track";
import { cn } from "cn";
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
  const track = useSelectionTrack<HTMLDivElement>(value);
  return (
    <ToggleGroup
      ref={track}
      size={size}
      spacing={1}
      className={cn(
        "selection-track gap-0.5 bg-segment-track/90 p-0.5 data-[size=sm]:rounded-lg",
        className,
      )}
      value={[String(value)]}
      aria-label={label}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={String(option.value)}
          className="data-[size=sm]:h-6 data-[size=lg]:h-8 px-2 text-muted-foreground hover:bg-transparent hover:text-ink transition-colors motion-reduce:transition-none aria-pressed:bg-transparent aria-pressed:text-ink"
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
