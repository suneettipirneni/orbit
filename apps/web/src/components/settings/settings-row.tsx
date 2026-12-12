import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export function SettingsRow({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="settings-row">
      <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <div className="min-w-0">
          <h3 className="text-control font-semibold">{label}</h3>
          {value && <p className="mt-0.5 text-caption text-muted-foreground">{value}</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}
