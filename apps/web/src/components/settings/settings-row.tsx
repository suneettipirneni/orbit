import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function SettingsRow({
  icon: Icon,
  tone = "blue",
  label,
  value,
  children,
}: {
  icon: LucideIcon;
  tone?: "blue" | "violet" | "mint" | "amber" | "slate";
  label: string;
  value?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="settings-row">
      <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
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
