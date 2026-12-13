import { useValueAction, type ChangeProps } from "@orbit/react-hooks";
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
  changeAction,
  className,
  size = "sm",
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode; name?: string }[];
  className?: string;
  size?: ComponentProps<typeof ToggleGroup>["size"];
} & ChangeProps<T>) {
  const { displayed, change, pending } = useValueAction(value, changeAction);
  const track = useSelectionTrack<HTMLDivElement>(displayed);
  return (
    <ToggleGroup
      ref={track}
      size={size}
      spacing={1}
      className={cn(
        "selection-track gap-0.5 bg-segment-track/90 p-0.5 data-[size=sm]:rounded-lg",
        className,
      )}
      value={[String(displayed)]}
      aria-busy={pending || undefined}
      data-pending={pending || undefined}
      aria-label={label}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={String(option.value)}
          className="data-[size=sm]:h-6 data-[size=lg]:h-8 px-2 text-muted-foreground hover:bg-transparent hover:text-ink transition-colors motion-reduce:transition-none aria-pressed:bg-transparent aria-pressed:text-ink"
          aria-label={option.name}
          value={String(option.value)}
          onClick={() => (onChange ?? change)(option.value)}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
