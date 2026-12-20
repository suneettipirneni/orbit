type Counts = { new: number; learning: number; review: number };

interface PhaseBarProps {
  /** Totals grouped by category. */
  counts: Counts;
  /** Total number of matching items. */
  total?: number;
}

/** Adjacent labels provide the counts. A neutral remainder represents unavailable cards. */
export function PhaseBar({ counts, total }: PhaseBarProps) {
  const available = counts.new + counts.learning + counts.review;
  return (
    <span className="phase-bar" aria-hidden="true">
      {(["new", "learning", "review"] as const).map((phase) =>
        counts[phase] ? (
          <i key={phase} data-phase={phase} style={{ flexGrow: counts[phase] }} />
        ) : null,
      )}
      {total !== undefined && total > available ? (
        <i style={{ flexGrow: total - available }} />
      ) : null}
    </span>
  );
}
