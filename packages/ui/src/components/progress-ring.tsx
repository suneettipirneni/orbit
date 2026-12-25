import type { ReactNode } from "react";

// The visible value doubles as the text alternative. No data leaves the track empty.
interface ProgressRingProps {
  /** Current value presented by the control. */
  value: number;
  /** Total number of matching items. */
  total: number;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function ProgressRing({ value, total, children }: ProgressRingProps) {
  const progress = total > 0 ? Math.min(100, Math.max(0, (value / total) * 100)) : 0;
  return (
    <span className="relative inline-grid size-28 shrink-0 place-items-center tabular-nums">
      <svg
        aria-hidden="true"
        className="absolute inset-0 size-full -rotate-90 fill-none"
        viewBox="0 0 88 88"
        strokeWidth="7"
      >
        <circle cx="44" cy="44" r="39" className="stroke-muted" />
        {progress > 0 && (
          <circle
            cx="44"
            cy="44"
            r="39"
            className="progress-arc stroke-chart-1"
            pathLength="100"
            strokeDasharray={progress + " 100"}
            strokeLinecap={progress < 3 || progress > 97 ? "butt" : "round"}
          />
        )}
      </svg>
      {children}
    </span>
  );
}
