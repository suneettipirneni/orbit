import type { ReactNode } from "react";
import { cn } from "cn";

interface PaneHeaderProps {
  /** Heading shown to the user. */
  title: ReactNode;
  /** Additional information for this item. */
  detail?: ReactNode;
  /** Size variant for the control. */
  size?: "section" | "title";
  /** Content rendered inside this component. */
  children?: ReactNode;
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
}

export function PaneHeader({
  title,
  detail,
  size = "section",
  children,
  className,
}: PaneHeaderProps) {
  return (
    <header
      data-slot="pane-header"
      className={cn(
        "flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line px-4 py-1.5",
        className,
      )}
    >
      <h2 className={cn("min-w-0 wrap-anywhere", size === "title" ? "text-title" : "text-section")}>
        {title}
      </h2>
      {detail != null && (
        <span className="text-caption text-muted-foreground tabular-nums">{detail}</span>
      )}
      {children && (
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1.5">{children}</div>
      )}
    </header>
  );
}
