type Counts = { new: number; learning: number; review: number };

/** Adjacent labels provide the counts. A neutral remainder represents unavailable cards. */
export function PhaseBar({ counts, total }: { counts: Counts; total?: number }) {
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
