import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

interface SettingsRowProps {
  /** Symbol displayed alongside the label. */
  icon: LucideIcon;
  /** Color treatment used to distinguish this item. */
  tone?: "blue" | "violet" | "mint" | "indigo" | "slate";
  /** Human-readable text identifying this control. */
  label: string;
  /** Current value presented by the control. */
  value?: ReactNode;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function SettingsRow({
  icon: Icon,
  tone = "blue",
  label,
  value,
  children,
}: SettingsRowProps) {
  return (
    <div role="group" aria-label={label} className="settings-row">
      <div className="flex min-w-0 flex-1 basis-40 items-center gap-3">
        <span aria-hidden="true" className="preference-icon" data-color={tone}>
          <Icon className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 className="text-control font-semibold">{label}</h3>
          {value && (
            <p className="mt-0.5 text-control wrap-anywhere text-muted-foreground">{value}</p>
          )}
        </div>
      </div>
      <div className="ml-auto flex max-w-full flex-wrap items-center">{children}</div>
    </div>
  );
}
