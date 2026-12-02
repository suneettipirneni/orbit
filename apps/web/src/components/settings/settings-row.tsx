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
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 flex-wrap items-center justify-between gap-4 py-5"
    >
      <div className="flex min-w-0 flex-1 basis-48 items-start gap-3">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <h3 className="text-control font-medium">{label}</h3>
          {value && <p className="mt-1 text-xs leading-5 text-muted-foreground">{value}</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}
