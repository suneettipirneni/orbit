import { useValueAction, type ChangeProps } from "@orbit/react-hooks";
import type { ComponentProps, ReactNode } from "react";
import { useSelectionTrack } from "../hooks/use-selection-track";
import { cn } from "cn";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

type Choice = string | number | boolean;

interface ViewSwitchProps<T extends Choice> {
  /** Human-readable text identifying this control. */
  label: string;
  /** Current value presented by the control. */
  value: T;
  /** Settings that control this operation. */
  options: readonly { value: T; label: ReactNode; name?: string }[];
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
  /** Size variant for the control. */
  size?: ComponentProps<typeof ToggleGroup>["size"];
}

export function ViewSwitch<T extends Choice>({
  label,
  value,
  options,
  onChange,
  changeAction,
  className,
  size = "sm",
}: ViewSwitchProps<T> & ChangeProps<T>) {
  const { displayed, change, pending } = useValueAction(value, changeAction);
  const track = useSelectionTrack<HTMLDivElement>(displayed);
  return (
    <ToggleGroup
      ref={track}
      size={size}
      spacing={1}
      className={cn(
        "selection-track gap-0.5 bg-segment-track p-[3px] rounded-lg data-[size=sm]:rounded-lg",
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
          className="rounded-[6px] data-[size=sm]:h-6 data-[size=lg]:h-8 px-2 text-muted-foreground hover:bg-transparent hover:text-ink transition-colors motion-reduce:transition-none aria-pressed:bg-transparent aria-pressed:text-ink"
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
